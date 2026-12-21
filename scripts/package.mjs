import { zipSync } from "fflate";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
const paths = [
  "local.mjs",
  "public/index.html",
  "dist/worker.js",
  "START.md",
  ...readdirSync("migrations")
    .filter((n) => n.endsWith(".sql"))
    .map((n) => "migrations/" + n),
];
const entries = Object.fromEntries(
  paths.map((p) => ["Mabishion-OS/" + p, readFileSync(p)]),
);
entries["Mabishion-OS/licenses/fflate.txt"] = readFileSync(
  "node_modules/fflate/LICENSE",
);
writeFileSync(
  "dist/Mabishion-OS.zip",
  zipSync(entries, { mtime: new Date(2020, 0, 1) }),
);
