import fs from "node:fs";
import ts from "../node_modules/typescript/lib/typescript.js";

const source = fs.readFileSync("bun.lock", "utf8");
const parsed = ts.parseConfigFileTextToJson("bun.lock", source);
if (parsed.error) throw new Error("Could not parse Bun lockfile");
const packages = new Map(Object.entries(parsed.config.packages));
const root = parsed.config.workspaces[""];
const fieldNames = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"];
const rootNames = new Set(fieldNames.flatMap((field) => Object.keys(root[field] ?? {})));
rootNames.delete("maplibre-gl");
const dependencies = (pkg) => fieldNames.flatMap((field) => Object.keys(pkg[2]?.[field] ?? {}));
const removed = new Set();
function prune(name) {
  const pkg = packages.get(name);
  if (!pkg || rootNames.has(name) || [...packages.values()].some((candidate) => dependencies(candidate).includes(name))) return;
  packages.delete(name);
  removed.add(name);
  dependencies(pkg).forEach(prune);
}
prune("maplibre-gl");
if (!removed.has("maplibre-gl")) throw new Error("MapLibre is still in use");
const lines = source.split(/\r?\n/);
const next = [];
for (const line of lines) {
  const key = /^    "([^"]+)": \[/.exec(line)?.[1];
  if (key && removed.has(key)) continue;
  if (line.trim() === '"maplibre-gl": "6.4.1",') continue;
  if (line === "" && next.at(-1) === "") continue;
  next.push(line);
}
const replacement = next.join("\n");
const check = ts.parseConfigFileTextToJson("bun.lock", replacement);
if (check.error || Object.keys(check.config.packages).length !== packages.size)
  throw new Error("Unexpected lockfile diff");
fs.writeFileSync("bun.lock", replacement);
const manifest = fs.readFileSync("package.json", "utf8");
fs.writeFileSync("package.json", manifest.replace(/^    "maplibre-gl".*\r?\n/m, ""));
console.log([...removed].join(", "));
