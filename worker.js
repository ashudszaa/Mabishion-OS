import { pipeline } from "./pipeline.js";
const base = "/api/v1/";
const fixtures = [
  [
    "Launch checklist",
    "Prepare a sample launch for Paper Moon Studio.",
    "One checklist for the demo team.",
  ],
  [
    "Template review",
    "Review a fictional travel planner for Orbit Press.",
    "A list of suggested edits.",
  ],
  [
    "Welcome guide",
    "Draft a sample onboarding guide for Cedar Club.",
    "A one-page guide.",
  ],
].map(([title, description, requestedOutcome]) => ({
  title,
  description,
  requestedOutcome,
}));
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.slice(base.length);
    const cid = crypto.randomUUID();
    const headers = { "Cache-Control": "no-store", "X-Correlation-Id": cid };
    const send = (body, status = 200) =>
      Response.json(body, { status, headers });
    const error = (status, code, fields = {}) =>
      send(
        {
          error: {
            code,
            message: code.replaceAll("_", " "),
            fields,
            correlationId: cid,
          },
        },
        status,
      );
    if (!url.pathname.startsWith(base)) return env.ASSETS.fetch(request);
    const qa =
      env.QA_TOKEN &&
      env.QA_TOKEN !== env.FOUNDER_TOKEN &&
      request.headers.get("Authorization") === "Bearer " + env.QA_TOKEN;
    if (!qa)
      if (
        !env.FOUNDER_TOKEN ||
        request.headers.get("Authorization") !== "Bearer " + env.FOUNDER_TOKEN
      )
        return error(401, "authentication_required");
    const db = env.DB;
    try {
      if (path.startsWith("pipeline/"))
        return await pipeline({
          request,
          db,
          path,
          role: qa ? "qa" : "founder",
          cid,
          send,
          error,
          headers,
        });
      if (path === "session") return send({ role: qa ? "qa" : "founder" });
      if (qa && !(request.method === "GET" && path === "tasks"))
        return error(403, "wrong_role");
      if (request.method === "GET") {
        if (path === "fixtures") return send(fixtures);
        if (path === "tasks" || path === "audit-events") {
          const cursor = Number(
            url.searchParams.get("cursor") ?? Number.MAX_SAFE_INTEGER,
          );
          if (!Number.isSafeInteger(cursor) || cursor < 1)
            return error(400, "invalid_cursor");
          const table = path === "tasks" ? "task" : "audit";
          const filter = url.searchParams.get("status");
          const params = [cursor];
          if (filter && table === "task") params.push(filter);
          const clause = params.length === 2 ? " AND status=?" : "";
          const { results } = await db
            .prepare(
              "SELECT * FROM " +
                table +
                " WHERE seq < ?" +
                clause +
                " ORDER BY seq DESC LIMIT 51",
            )
            .bind(...params)
            .all();
          return send({
            items: results.slice(0, 50),
            next: results.length > 50 ? results[49].seq : null,
          });
        }
        if (path.startsWith("tasks/")) {
          const row = await db
            .prepare("SELECT * FROM task WHERE id=?")
            .bind(path.slice(6))
            .first();
          return row ? send(row) : error(404, "missing_task");
        }
      }
      if (request.method !== "POST" || path !== "intake-items")
        return error(404, "unknown_route");
      const key = request.headers.get("Idempotency-Key");
      if (!uuid.test(key)) return error(400, "invalid_key");
      const body = await request.json().catch(() => null);
      if (!body || typeof body !== "object" || Array.isArray(body))
        return error(400, "invalid_body");
      const fields = {};
      const data = {};
      for (const [name, max] of Object.entries({
        title: 120,
        description: 2000,
        requestedOutcome: 500,
      })) {
        data[name] = body[name];
        if (
          typeof body[name] !== "string" ||
          !body[name].trim() ||
          [...body[name]].length > max
        )
          fields[name] = "Required, up to " + max + " characters";
      }
      data.priority = body.priority === undefined ? "medium" : body.priority;
      data.dataIsFictional = body.dataIsFictional;
      if (!["low", "medium", "high"].includes(data.priority))
        fields.priority = "Choose low, medium or high";
      if (data.dataIsFictional !== true)
        fields.dataIsFictional = "Confirm fictional data";
      if (Object.keys(body).some((k) => !Object.hasOwn(data, k)))
        fields.body = "Unexpected field";
      if (
        !fixtures.some((f) => Object.keys(f).every((k) => f[k] === data[k]))
      ) {
        fields.fixture = "Use one supplied example";
        for (const k of Object.keys(fixtures[0]))
          if (!fixtures.some((f) => f[k] === data[k]))
            fields[k] ??= "Choose a supplied value";
      }
      if (Object.keys(fields).length)
        return error(422, "invalid_intake", fields);
      const payload = JSON.stringify(data);
      const id = crypto.randomUUID();
      const task = crypto.randomUUID();
      // Only the winning insert owns this new intake ID. D1 commits the batch atomically.
      const [insert, , , lookup] = await db.batch([
        db
          .prepare(
            "INSERT INTO intake(id,request_key,payload) VALUES(?,?,?) ON CONFLICT(request_key) DO NOTHING",
          )
          .bind(id, key.toLowerCase(), payload),
        db
          .prepare(
            "INSERT INTO task(id,intake_id,title,priority) SELECT ?,id,?,? FROM intake WHERE id=?",
          )
          .bind(task, data.title, data.priority, id),
        db
          .prepare(
            "INSERT INTO audit(actor,action,subject,correlation) SELECT 'founder','task_created',id,? FROM task WHERE intake_id=?",
          )
          .bind(cid, id),
        db
          .prepare(
            "SELECT task.*,intake.payload FROM task JOIN intake ON task.intake_id=intake.id WHERE request_key=?",
          )
          .bind(key.toLowerCase()),
      ]);
      const { payload: previous, ...result } = lookup.results[0];
      return previous === payload
        ? send(result, insert.meta.changes ? 201 : 200)
        : error(409, "key_conflict");
    } catch {
      return error(503, "storage_unavailable");
    }
  },
};
