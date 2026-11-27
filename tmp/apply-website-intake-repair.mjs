import assert from "node:assert/strict";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "@babel/parser";

const site = realpathSync(resolve("../ZeroGrid Website"));
const allowed = ["src/app/contact/ContactClient.jsx", "src/app/api/contact/route.js"];
const edits = JSON.parse(readFileSync("tmp/website-intake-repair.json", "utf8"));
assert.deepEqual(edits.map(edit => edit.path), allowed);
for (const edit of edits) {
  const target = resolve(site, edit.path);
  assert.equal(realpathSync(target), target);
  assert.equal(readFileSync(target, "utf8"), edit.original, `${edit.path} changed since review`);
  parse(edit.updated, { sourceType: "module", plugins: ["jsx"] });
}
for (const edit of edits) {
  writeFileSync(resolve(site, edit.path), edit.updated);
  console.log(`Updated ${edit.path}`);
}
