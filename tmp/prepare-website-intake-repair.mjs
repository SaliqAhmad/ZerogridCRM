import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import vm from "node:vm";

const site = resolve("../ZeroGrid Website");
const file = (path) => readFileSync(resolve(site, path), "utf8");
const replaceSection = (source, from, to, replacement) => {
  const start = source.indexOf(from);
  const end = source.indexOf(to, start);
  assert(start >= 0 && end > start);
  return source.slice(0, start) + replacement + source.slice(end);
};

const page = "src/app/contact/ContactClient.jsx";
const route = "src/app/api/contact/route.js";
const originalPage = file(page);
const originalRoute = file(route);
const updatedPage = replaceSection(originalPage,
  "    const inquiryLabels =",
  "      setSubmitted(true);",
  `    try {
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...formData,
          inquiryType,
          billRange: inquiryType !== "support" ? billRange : undefined,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || data?.success !== true || !data.leadId || !data.referenceTicket) {
        throw new Error(
          data?.error || "We could not submit your inquiry. Please try again or email info@zerogridhomes.com."
        );
      }

      setTicketId(data.referenceTicket);
`).replace('useState("ZG-HVAC-9402")', 'useState("")');
let updatedRoute = replaceSection(originalRoute.replaceAll("\r\n", "\n"),
  "    // Server-only CRM configuration",
  "    // Build CRM lead payload",
  `    const crmApiUrl = process.env.ZEROGRID_CRM_API_URL?.trim();
    const crmApiKey = process.env.ZEROGRID_CRM_API_KEY?.trim();
    if (!crmApiUrl || !crmApiKey) {
      console.error("[ZeroGrid Website] CRM intake is missing server configuration");
      return NextResponse.json(
        { error: "Online inquiries are temporarily unavailable. Please email info@zerogridhomes.com." },
        { status: 503 }
      );
    }

    const crmEndpoint = new URL("/api/public/v1/leads", crmApiUrl);

`);
updatedRoute = updatedRoute.replace('      status: "new",\r\n', '').replace('      status: "new",\n', '');
updatedRoute = updatedRoute.replace('fetch(`${crmApiUrl}/api/public/v1/leads`, {', 'fetch(crmEndpoint, {');
updatedRoute = updatedRoute.replace('      body: JSON.stringify(crmPayload),',
  '      body: JSON.stringify(crmPayload),\n      cache: "no-store",\n      signal: AbortSignal.timeout(12000),');
updatedRoute = updatedRoute.replace('console.error("[ZeroGrid Website] CRM API error:", crmResponse.status, crmData);',
  'console.error("[ZeroGrid Website] CRM API error:", crmResponse.status, crmData?.error?.code);');
updatedRoute = replaceSection(updatedRoute,
  "    // Successfully created or identified duplicate",
  "    return NextResponse.json({\n      success: true,",
  `    const leadId = crmData?.id;
    if (typeof leadId !== "string" || !leadId.trim()) {
      console.error("[ZeroGrid Website] CRM response did not contain a lead ID");
      return NextResponse.json(
        { error: "We could not confirm your inquiry. Please try again." },
        { status: 502 }
      );
    }
    const referenceTicket = \`ZG-HVAC-\${leadId.slice(0, 8).toUpperCase()}\`;

`);
assert(!updatedPage.includes("formsubmit.co") && !updatedRoute.includes("formsubmit.co"));
assert(updatedPage.includes('fetch("/api/contact"') && updatedRoute.includes('fetch(crmEndpoint'));

const successId = "5c1c3a22-4e30-4792-9cea-a67cd3387a70";
let upstreamResponse;
let upstreamCalls = 0;
const process = { env: {} };
const context = {
  process, URL, AbortSignal, console: { error() {} },
  NextResponse: { json: (body, init) => Response.json(body, init) },
  fetch: async (url, options) => {
    upstreamCalls++;
    assert.equal(url.href, "https://crm.example.test/api/public/v1/leads");
    assert.equal(options.headers["x-api-key"], "fixture-only");
    assert.equal(options.method, "POST");
    const payload = JSON.parse(options.body);
    assert.equal(payload.source, "website");
    assert.equal(payload.service_type, "hvac");
    assert.match(payload.notes, /\[Inquiry Type: Heat Pumps\]/);
    assert.equal(payload.phone, undefined);
    return upstreamResponse;
  },
};
const post = vm.runInNewContext(updatedRoute.replace(/^import[^\n]*\n/, "").replace("export async function", "async function") + "\nPOST", context);
const request = { json: async () => ({ name: "QA homeowner", email: "qa@example.test", inquiryType: "heat-pumps" }) };
assert.equal((await post(request)).status, 503);
assert.equal(upstreamCalls, 0);
process.env = { ZEROGRID_CRM_API_URL: "https://crm.example.test/", ZEROGRID_CRM_API_KEY: "fixture-only" };
upstreamResponse = Response.json({ id: successId, duplicate: false }, { status: 201 });
assert.deepEqual(await (await post(request)).json(), {
  success: true, leadId: successId, duplicate: false, referenceTicket: "ZG-HVAC-5C1C3A22",
});
upstreamResponse = Response.json({ id: successId, duplicate: true });
assert.equal((await (await post(request)).json()).duplicate, true);
upstreamResponse = Response.json({ success: true });
assert.equal((await post(request)).status, 502);
upstreamResponse = Response.json({ error: { code: "internal_error", message: "Intake unavailable" } }, { status: 503 });
assert.equal((await post(request)).status, 502);

writeFileSync("tmp/website-intake-repair.json", JSON.stringify([
  { path: page, original: originalPage, updated: preserveLineEndings(originalPage, updatedPage) },
  { path: route, original: originalRoute, updated: preserveLineEndings(originalRoute, updatedRoute) },
]));
console.log("Verified CRM success, duplicate, missing configuration, missing lead ID, and upstream failure.");

function preserveLineEndings(original, updated) {
  return original.includes("\r\n") ? updated.replace(/\r?\n/g, "\r\n") : updated;
}
