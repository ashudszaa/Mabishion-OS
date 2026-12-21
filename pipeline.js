import { zipSync, strToU8, unzipSync, strFromU8 } from "fflate";

const hash = async (bytes) =>
  Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (n) => n.toString(16).padStart(2, "0"),
  ).join("");

// Self-contained, fixed template for the synthetic intake workflow.
function automate(input, records) {
  const { key, title, priority, dataIsFictional } = input;
  if (
    !dataIsFictional ||
    typeof title !== "string" ||
    !title.trim() ||
    !key ||
    !["high", "medium", "low"].includes(priority)
  )
    throw Error("Invalid fixture");
  const task = { id: key, title, priority, status: "Open" };
  if (
    records.has(key) &&
    JSON.stringify(records.get(key)) !== JSON.stringify(task)
  )
    throw Error("Conflict");
  records.set(key, task);
  return [...records.values()];
}

function build(task, state) {
  const input = {
    key: task.id,
    title: task.title,
    priority: task.priority,
    dataIsFictional: true,
  };
  const expected = [
    { id: task.id, title: task.title, priority: task.priority, status: "Open" },
  ];
  const records = new Map();
  automate(input, records);
  if (JSON.stringify(automate(input, records)) !== JSON.stringify(expected))
    throw Error("Self-test failed");
  const files = {
    "plan.json": JSON.stringify(state),
    "input.json": JSON.stringify(input),
    "expected.json": JSON.stringify(expected),
    "builder-test.json": JSON.stringify({
      duplicateSubmissions: 2,
      tasks: records.size,
      passed: true,
    }),
    "README.txt":
      "In the Office QA workspace choose Run verification. The cloud runner checks this revision, processes the fixture twice and compares the result with expected.json. Record your independent review separately.",
    "workflow.json": JSON.stringify({
      operation: "intake-to-task",
      version: 1,
      replays: 2,
    }),
    "workflow-source.txt": automate.toString(),
  };
  return zipSync(
    Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])),
    { level: 0, mtime: new Date(2020, 0, 1) },
  );
}

// Only interpret the supported data contract. Never evaluate code from an archive.
function verifyArtifact(bytes, task, current) {
  const files = unzipSync(bytes);
  const read = (name) => JSON.parse(strFromU8(files[name]));
  const spec = read("workflow.json"),
    plan = read("plan.json"),
    input = read("input.json");
  if (
    spec.operation !== "intake-to-task" ||
    spec.version !== 1 ||
    spec.replays !== 2 ||
    plan.planHash !== current.planHash ||
    plan.run !== current.run ||
    plan.attempt !== current.attempt ||
    input.key !== task.id ||
    input.title !== task.title ||
    input.priority !== task.priority ||
    input.dataIsFictional !== true
  )
    return null;
  const records = new Map();
  for (let i = 0; i < spec.replays; i++) automate(input, records);
  const output = [...records.values()];
  if (
    output.length !== 1 ||
    JSON.stringify(output) !== JSON.stringify(read("expected.json"))
  )
    return null;
  return { checksum: current.checksum, submissions: spec.replays, output };
}

export async function pipeline({
  request,
  db,
  path,
  role,
  cid,
  send,
  error,
  headers,
}) {
  const [, id, action, extra] = path.split("/");
  if (extra !== undefined || !id) return error(404, "unknown_route");
  const task = await db
    .prepare("SELECT * FROM task WHERE id=?")
    .bind(id)
    .first();
  if (!task) return error(404, "missing_task");
  const history = (
    await db
      .prepare(
        "SELECT action,actor,state,created_at FROM pipeline WHERE task_id=? ORDER BY step",
      )
      .bind(id)
      .all()
  ).results.map((r) => ({ ...r, ...JSON.parse(r.state), state: undefined }));
  const current = history.at(-1) ?? { step: 0, revision: 0, status: "Open" };
  const artifact = async () => {
    const row = await db
      .prepare("SELECT artifact FROM pipeline WHERE task_id=? AND step=?")
      .bind(id, current.exportStep)
      .first();
    return new Uint8Array(row.artifact);
  };
  if (request.method === "GET") {
    if (!action) return send({ task, current, history });
    if (action === "export" && current.exportStep) {
      const bytes = await artifact();
      if ((await hash(bytes)) !== current.checksum)
        return error(409, "artifact_changed");
      return new Response(bytes, {
        headers: {
          ...headers,
          "X-Checksum": current.checksum,
          "Content-Type": "application/zip",
          "Content-Disposition": 'attachment; filename="workflow.zip"',
        },
      });
    }
    return error(404, "missing_export");
  }
  if (request.method !== "POST" || !action)
    return error(405, "invalid_operation");
  if (["qa", "verify"].includes(action) !== (role === "qa"))
    return error(403, "wrong_role");
  const key = request.headers.get("Idempotency-Key");
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(key))
    return error(400, "invalid_key");
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || JSON.stringify(body).length > 4000)
    return error(422, "invalid_request");
  const raw = JSON.stringify(body);
  const replay = async () => {
    const prev = await db
      .prepare(
        "SELECT task_id,action,request_body,state FROM pipeline WHERE request_key=?",
      )
      .bind(key)
      .first();
    if (prev)
      return prev.task_id === id &&
        prev.action === action &&
        prev.request_body === raw
        ? send(JSON.parse(prev.state))
        : error(409, "key_conflict");
  };
  const prior = await replay();
  if (prior) return prior;
  if (body.step !== current.step || current.status === "Accepted")
    return error(409, "stale_or_closed");
  const step = current.step + 1;
  let state = {
    step,
    revision: current.revision,
    plan: current.plan,
    planHash: current.planHash,
    run: current.run,
    attempt: current.attempt,
    exportStep: current.exportStep,
    checksum: current.checksum,
  };
  let bytes = null;
  if (action === "plan") {
    if (
      typeof body.plan !== "string" ||
      !body.plan.trim() ||
      body.plan.length > 1200
    )
      return error(422, "invalid_plan");
    const revision = current.revision + 1;
    const plan = body.plan.trim();
    state = {
      step,
      revision,
      plan,
      planHash: await hash(strToU8(JSON.stringify([id, revision, plan]))),
      status: "Draft",
    };
  } else if (!current.planHash || body.planHash !== current.planHash)
    return error(409, "wrong_revision");
  else if (action === "approve" && current.status === "Draft")
    state.status = "Plan approved";
  else if (
    (action === "build" && current.status === "Plan approved") ||
    (action === "retry" && current.status === "QA failed")
  ) {
    state.run = current.run ?? crypto.randomUUID();
    state.attempt = (current.attempt ?? 0) + 1;
    state.exportStep = step;
    delete state.checksum;
    bytes = build(task, state);
    state.checksum = await hash(bytes);
    state.status = "Awaiting QA";
  } else if (
    ["qa", "verify", "accept"].includes(action) &&
    current.checksum &&
    body.checksum === current.checksum
  ) {
    const stored = await artifact();
    if ((await hash(stored)) !== current.checksum)
      return error(409, "artifact_changed");
    if (action === "verify" && current.status === "Awaiting QA") {
      try {
        state.verification = verifyArtifact(stored, task, current);
      } catch {
        return error(409, "unsupported_export");
      }
      if (!state.verification) return error(409, "verification_failed");
      state.status = "Awaiting QA";
    } else if (
      action === "qa" &&
      ["Awaiting QA", "QA passed"].includes(current.status)
    ) {
      if (
        !["PASS", "FAIL"].includes(body.result) ||
        typeof body.report !== "string" ||
        !body.report.trim()
      )
        return error(422, "report_required");
      if (
        body.result === "PASS" &&
        (current.action !== "verify" ||
          current.verification?.checksum !== current.checksum)
      )
        return error(409, "verification_required");
      state.verification = current.verification;
      state.status = body.result === "PASS" ? "QA passed" : "QA failed";
      state.report = body.report;
    } else if (action === "accept" && current.status === "QA passed") {
      state.status = "Accepted";
      state.qaStep = current.step;
    } else return error(409, "gate_blocked");
  } else return error(409, "gate_blocked");
  // Competing actions cannot both claim the next step. The trigger audits the winner.
  const saved = await db
    .prepare(
      "INSERT INTO pipeline(task_id,step,action,actor,state,request_key,request_body,correlation,artifact) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING",
    )
    .bind(id, step, action, role, JSON.stringify(state), key, raw, cid, bytes)
    .run();
  if (!saved.meta.changes)
    return (await replay()) ?? error(409, "concurrent_update");
  return send(state, 201);
}
