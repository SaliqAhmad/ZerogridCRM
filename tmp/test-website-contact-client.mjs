import { parse } from "@babel/parser";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import vm from "node:vm";

const edits = JSON.parse(readFileSync("tmp/website-intake-repair.json", "utf8"));
for (const { path, updated } of edits) {
  assert.equal(readFileSync(`../ZeroGrid Website/${path}`, "utf8"), updated);
}
const source = edits[0].updated;
const component = parse(source, { sourceType: "module", plugins: ["jsx"] })
  .program.body.find(node => node.type === "ExportDefaultDeclaration").declaration;
const handler = component.body.body
  .find(node => node.type === "VariableDeclaration" && node.declarations[0].id.name === "handleSubmit")
  .declarations[0].init;
let response;
let submitted = false;
let ticket;
let error;
const submit = vm.runInNewContext(source.slice(handler.start, handler.end), {
  setLoading() {}, setErrorMessage(value) { error = value; },
  setSubmitted(value) { submitted = value; }, setTicketId(value) { ticket = value; },
  console: { error() {} },
  formData: { name: "QA Homeowner", email: "qa@example.test", phone: "" },
  inquiryType: "heat-pumps", billRange: "$150 - $300",
  fetch: async (url, options) => {
    assert.equal(url, "/api/contact");
    assert.equal(options.method, "POST");
    assert.equal(JSON.parse(options.body).inquiryType, "heat-pumps");
    return response;
  },
});
const event = { preventDefault() {} };
response = Response.json({ success: true, provider: "formsubmit" });
await submit(event);
assert.equal(submitted, false);
assert(error);
response = Response.json({ error: "Intake failed" }, { status: 502 });
await submit(event);
assert.equal(submitted, false);
assert.equal(error, "Intake failed");
response = Response.json({ success: true, leadId: "5c1c3a22-4e30-4792-9cea-a67cd3387a70", referenceTicket: "ZG-HVAC-5C1C3A22" });
await submit(event);
assert.equal(submitted, true);
assert.equal(ticket, "ZG-HVAC-5C1C3A22");
assert.equal(error, null);
console.log("Verified the website client posts to the contact route and displays a CRM confirmation only.");
