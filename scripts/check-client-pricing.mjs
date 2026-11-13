import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

// Check the emitted browser assets, not just imports: tree-shaking or a client
// fallback can unexpectedly pull a server pricing module into the public build.
const source = readFileSync("src/lib/proposals/catalog-costs.server.ts", "utf8");
const costs = new Map(
  [...source.matchAll(/(?:["']([^"']+)["']|(\w+))\s*:\s*([\d.]+(?:e[+-]?\d+)?)/gi)].map((entry) => [
    entry[1] ?? entry[2],
    Number(entry[3]),
  ]),
);
if (!costs.size) throw new Error("No private catalog references found for the build check.");
const root = process.argv[2] ?? ".vercel/output/static";
function files(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(directory, entry.name)) : [join(directory, entry.name)],
  );
}
let checked = 0;
for (const file of files(root).filter((file) => file.endsWith(".js"))) {
  checked++;
  const code = readFileSync(file, "utf8");
  for (const entry of code.matchAll(
    /(?:[`"']([^`"']+)[`"']|(\w+))\s*:\s*([\d.]+(?:e[+-]?\d+)?)/gi,
  )) {
    const key = entry[1] ?? entry[2];
    if (costs.has(key) && Number(entry[3]) > 0 && Number(entry[3]) === costs.get(key))
      throw new Error(`Private catalog price map found in public asset ${file}.`);
  }
  for (const match of code.matchAll(
    /(?:\bid|["']id["'])\s*:\s*[`"']([^`"']+)[`"']([^}]{0,3000})}/g,
  )) {
    if (!costs.has(match[1])) continue;
    const literal = /(?:\bcost|["']cost["'])\s*:\s*([\d.]+(?:e[+-]?\d+)?)/i.exec(match[2]);
    if (literal && Number(literal[1]) > 0 && Number(literal[1]) === costs.get(match[1]))
      throw new Error(
        `Private equipment pricing found in public asset ${file}. Check browser imports of server modules.`,
      );
  }
}
if (!checked) throw new Error("No public JavaScript assets found; run the production build first.");
console.log(`Financial boundary check passed for ${checked} public JavaScript assets.`);
