import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

import { Miniflare } from "miniflare";
import { unstable_splitSqlQuery } from "wrangler";
import { after } from "node:test";

const token = crypto.randomUUID();
const qa = crypto.randomUUID();
const runtime = new Miniflare({
  host: "127.0.0.1",
  port: 0,
  modules: true,
  scriptPath: "dist/worker.js",
  compatibilityDate: "2026-01-01",
  d1Databases: ["DB"],
  bindings: { FOUNDER_TOKEN: token, QA_TOKEN: qa },
});
after(() => runtime.dispose());
const db = await runtime.getD1Database("DB");
for (const file of readdirSync("migrations")
  .filter((f) => f.endsWith(".sql"))
  .sort()) {
  const statements = unstable_splitSqlQuery(
    readFileSync("migrations/" + file, "utf8"),
  );
  await db.batch(statements.map((sql) => db.prepare(sql)));
}
const url = new URL("/api/v1/", await runtime.ready).href;
const headers = { Authorization: "Bearer " + token };
const get = async (path) => (await fetch(url + path, { headers })).json();
const key = crypto.randomUUID();
const post = (data, k = key) =>
  fetch(url + "intake-items", {
    method: "POST",
    headers: {
      ...headers,
      "Idempotency-Key": k,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(data),
  });
const sample = { ...(await get("fixtures"))[0], dataIsFictional: true };

test("Founder authentication", async () => {
  for (const path of ["tasks", "fixtures", "audit-events"])
    assert.equal((await fetch(url + path)).status, 401);
});
test("Invalid input cannot create tasks", async () => {
  const before = await get("tasks");
  for (const patch of [
    { dataIsFictional: false },
    { title: "" },
    { description: "a".repeat(2001) },
    { requestedOutcome: "x".repeat(501) },
    { title: "Unapproved data" },
    { priority: "urgent" },
  ]) {
    const r = await post({ ...sample, ...patch }, crypto.randomUUID());
    assert.equal(r.status, 422);
    assert.ok((await r.json()).error.fields[Object.keys(patch)[0]]);
  }
  assert.equal((await post(sample, "invalid")).status, 400);
  assert.deepEqual(await get("tasks"), before);
});
test("Concurrent submissions create one task and one audit event", async () => {
  const responses = await Promise.all([
    post(sample),
    post(sample),
    post(sample),
  ]);
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 200, 201]);
  const rows = await Promise.all(responses.map((r) => r.json()));
  const row = rows[0];
  assert.equal(row.priority, "medium");
  assert.deepEqual(rows, [row, row, row]);
  assert.deepEqual(await get("tasks/" + row.id), row);
  assert.equal((await post({ ...sample, priority: "high" })).status, 409);
  assert.equal(
    (await get("tasks")).items.filter((t) => t.intake_id === row.intake_id)
      .length,
    1,
  );
  assert.equal(
    (await get("audit-events")).items.filter((a) => a.subject === row.id)
      .length,
    1,
  );
});

import { unzipSync } from "fflate";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("Versioned approvals, artifact replay, role separation and QA recovery", async () => {
  const { id } = await (await post(sample, crypto.randomUUID())).json();
  const route = url + "pipeline/" + id + "/";
  let state = { step: 0 };
  const call = (name, data = {}, secret = token, k = crypto.randomUUID()) =>
    fetch(route + name, {
      method: "POST",
      headers: { Authorization: "Bearer " + secret, "Idempotency-Key": k },
      body: JSON.stringify({
        step: state.step,
        planHash: state.planHash,
        checksum: state.checksum,
        ...data,
      }),
    });
  async function advance(...args) {
    const r = await call(...args);
    assert.equal(r.status, 201, args[0] + " " + r.status);
    state = await r.json();
  }
  await advance("plan", { plan: "one task" });
  const old = state;
  assert.equal((await call("build")).status, 409);
  await advance("plan", { plan: "one open task" });
  assert.equal((await call("approve", { planHash: old.planHash })).status, 409);
  assert.equal((await call("approve", {}, qa)).status, 403);
  await advance("approve");
  const replies = await Promise.all([call("build"), call("build")]);
  assert.deepEqual(replies.map((r) => r.status).sort(), [201, 409]);
  state = await replies.find((r) => r.status === 201).json();
  const first = state;
  assert.equal((await call("accept")).status, 409);
  const report = { result: "PASS", report: "Synthetic test" };
  assert.equal((await call("qa", report)).status, 403);
  await advance("qa", { ...report, result: "FAIL" }, qa);
  await advance("retry");
  assert.equal(first.run, state.run);
  assert.notEqual(first.checksum, state.checksum);
  assert.equal(
    (await call("qa", { ...report, checksum: first.checksum }, qa)).status,
    409,
  );
  const zip = Buffer.from(
    await (
      await fetch(route + "export", {
        headers: { Authorization: "Bearer " + qa },
      })
    ).arrayBuffer(),
  );
  assert.equal(createHash("sha256").update(zip).digest("hex"), state.checksum);
  const files = unzipSync(zip);
  const dir = mkdtempSync(join(tmpdir(), "office-"));
  try {
    for (const file of ["run.mjs", "input.json"])
      writeFileSync(join(dir, file), files[file]);
    const output = execFileSync(process.execPath, ["run.mjs"], {
      cwd: dir,
      encoding: "utf8",
      timeout: 5000,
    });
    assert.deepEqual(
      JSON.parse(output),
      JSON.parse(Buffer.from(files["expected.json"])),
    );
  } finally {
    rmSync(dir, { recursive: true });
  }
  await advance("qa", report, qa);
  assert.equal(
    (await call("accept", { checksum: first.checksum })).status,
    409,
  );
  await advance("accept");
  assert.equal(state.status, "Accepted");
  assert.equal((await call("plan", { plan: "changed" })).status, 409);
});

test("QA can supersede PASS with FAIL, stale founder acceptance cannot override it", async () => {
  const { id } = await (await post(sample, crypto.randomUUID())).json();
  const path = "pipeline/" + id;
  async function request(
    action,
    state,
    params = {},
    secret = token,
    key = crypto.randomUUID(),
  ) {
    return fetch(url + path + "/" + action, {
      method: "POST",
      headers: { Authorization: "Bearer " + secret, "Idempotency-Key": key },
      body: JSON.stringify({
        step: state.step,
        planHash: state.planHash,
        checksum: state.checksum,
        ...params,
      }),
    });
  }
  const draft = await (
    await request("plan", { step: 0 }, { plan: "Verify output" })
  ).json();
  const approved = await (await request("approve", draft)).json();
  const buildKey = crypto.randomUUID();
  const built = await (
    await request("build", approved, {}, token, buildKey)
  ).json();
  const replay = await request("build", approved, {}, token, buildKey);
  assert.equal(replay.status, 200);
  assert.deepEqual(await replay.json(), built);
  const pass = await (
    await request("qa", built, { report: "Initial test", result: "PASS" }, qa)
  ).json();
  const failed = await (
    await request("qa", pass, { report: "Regression", result: "FAIL" }, qa)
  ).json();
  assert.equal(failed.status, "QA failed");
  assert.equal((await request("accept", pass)).status, 409);
  assert.equal((await request("accept", failed)).status, 409);
  const page = await get("tasks?status=QA%20failed");
  assert.ok(page.items.some((t) => t.id === id));
  assert.ok(page.items.every((t) => t.status === "QA failed"));
  assert.equal((await get(path)).history.length, 5);
});

test("Audit and artifact history reject modification", async () => {
  await assert.rejects(
    db.prepare("UPDATE audit SET actor='other'").run(),
    /append only/,
  );
  await assert.rejects(
    db.prepare("DELETE FROM pipeline WHERE artifact IS NOT NULL").run(),
    /immutable/,
  );
  assert.equal(
    (
      await fetch(url + "audit-events", {
        headers: { Authorization: "Bearer " + qa },
      })
    ).status,
    403,
  );
  assert.equal((await fetch(url + "tasks?cursor=-1", { headers })).status, 400);
});
