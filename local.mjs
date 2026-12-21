// Local edition. No cloud credentials or package downloads are required at runtime.
import { DatabaseSync, backup } from "node:sqlite";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import {
  readFileSync,
  readdirSync,
  mkdirSync,
  writeFileSync,
  existsSync,
} from "node:fs";
import { homedir } from "node:os";
import { resolve, join } from "node:path";
import worker from "./dist/worker.js";

process.umask(0o077);
const data = resolve(
  process.env.MABISHION_DATA || join(homedir(), ".mabishion-office"),
);
mkdirSync(data, { recursive: true, mode: 0o700 });
const keys = join(data, "access.json");
if (!existsSync(keys)) {
  const generate = () => randomBytes(32).toString("hex");
  writeFileSync(
    keys,
    JSON.stringify(
      { FOUNDER_TOKEN: generate(), QA_TOKEN: generate() },
      null,
      2,
    ),
    { flag: "wx", mode: 0o600 },
  );
}
const { FOUNDER_TOKEN, QA_TOKEN } = JSON.parse(readFileSync(keys, "utf8"));
if (
  ![FOUNDER_TOKEN, QA_TOKEN].every(
    (k) => typeof k === "string" && k.length >= 32,
  ) ||
  FOUNDER_TOKEN === QA_TOKEN
)
  throw Error("Two distinct local keys are required");
const file = join(data, "office.sqlite");
const db = new DatabaseSync(file);
db.exec(
  "PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;",
);
function atomic(fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const value = fn();
    db.exec("COMMIT");
    return value;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}
atomic(() => {
  db.exec("CREATE TABLE IF NOT EXISTS migrations(name TEXT PRIMARY KEY)");
  const dir = new URL("./migrations/", import.meta.url);
  for (const name of readdirSync(dir)
    .filter((n) => n.endsWith(".sql"))
    .sort()) {
    if (db.prepare("SELECT 1 FROM migrations WHERE name=?").get(name)) continue;
    db.exec(readFileSync(new URL(name, dir), "utf8"));
    db.prepare("INSERT INTO migrations VALUES (?)").run(name);
  }
});
if (process.argv[2] === "backup") {
  const destination = join(data, "backup-" + Date.now() + ".sqlite");
  await backup(db, destination);
  db.close();
  console.log(destination);
  process.exit(0);
}
// Implement just the D1 operations used by the shared Worker.
const DB = {
  prepare(sql) {
    const stmt = db.prepare(sql);
    return {
      bind(...args) {
        return {
          first: () => stmt.get(...args),
          all: () => ({ results: stmt.all(...args) }),
          run: () => ({ meta: stmt.run(...args) }),
          query: () => stmt.columns().length > 0,
        };
      },
    };
  },
  batch(statements) {
    return atomic(() => statements.map((s) => (s.query() ? s.all() : s.run())));
  },
};
const html = readFileSync(new URL("./public/index.html", import.meta.url));
const server = createServer(async (req, res) => {
  const origin = "http://127.0.0.1:" + server.address().port;
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  );
  const stop = (status) => res.writeHead(status).end();
  try {
    if (
      req.headers.host !== origin.slice(7) ||
      (req.headers.origin && req.headers.origin !== origin)
    )
      return stop(403);
    if (req.url === "/" && req.method === "GET")
      return res
        .writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
        .end(html);
    if (!req.url.startsWith("/api/v1/")) return stop(404);
    if (!["GET", "POST"].includes(req.method)) return stop(405);
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 32768) return stop(413);
      chunks.push(chunk);
    }
    const request = new Request(origin + req.url, {
      method: req.method,
      headers: req.headers,
      body: req.method === "POST" ? Buffer.concat(chunks) : undefined,
    });
    const response = await worker.fetch(request, {
      DB,
      FOUNDER_TOKEN,
      QA_TOKEN,
    });
    const bytes = Buffer.from(await response.arrayBuffer());
    res
      .writeHead(response.status, Object.fromEntries(response.headers))
      .end(bytes);
  } catch {
    stop(500);
  }
});
server.listen(Number(process.env.PORT ?? 8794), "127.0.0.1", () => {
  console.log("Mabishion Office http://127.0.0.1:" + server.address().port);
  console.log("Private access keys in " + keys);
});
