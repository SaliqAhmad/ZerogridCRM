// Local synthetic performance fixture. See docs/crm-performance-audit.md for the build command.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { Readable } from "node:stream";
import { readFile } from "node:fs/promises";
import { resolve, extname } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "../tmp/mobile-qa/node_modules/playwright-core/index.mjs";

const appPort = 4187,
  dbPort = 4188;
const root = resolve(".vercel/output");
const orgId = "11111111-1111-4111-8111-111111111111",
  userId = "22222222-2222-4222-8222-222222222222";
const user = {
  id: userId,
  email: "fixture@example.test",
  aud: "authenticated",
  role: "authenticated",
  user_metadata: {},
  app_metadata: {},
};
const org = {
  id: orgId,
  name: "Audit Workspace",
  slug: "audit",
  status: "active",
  logo_url: null,
  theme: {},
};
const token = [
  '{"alg":"HS256","typ":"JWT"}',
  JSON.stringify({ sub: userId, exp: 4102444800 }),
  "fixture",
]
  .map((x) => Buffer.from(x).toString("base64url"))
  .join(".");
const session = {
  access_token: token,
  refresh_token: "fixture-refresh",
  expires_at: 4102444800,
  expires_in: 3600,
  token_type: "bearer",
  user,
};
const counts = {};
let mode = "normal";
const db = createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost"),
    path = url.pathname.split("/").at(-1);
  res.setHeader("access-control-allow-origin", "*");
  res.setHeader("access-control-allow-headers", "*");
  if (req.method === "OPTIONS") {
    res.writeHead(204).end();
    return;
  }
  counts[path] = (counts[path] ?? 0) + 1;
  if (mode === "hang" && path === "organization_members") return;
  await new Promise((r) => setTimeout(r, Number(process.env.CRM_FIXTURE_HOP_MS ?? 60)));
  const send = (body, status = 200) =>
    res
      .writeHead(status, {
        "content-type": "application/json",
        "content-range": Array.isArray(body) && body.length ? "0-0/1" : "*/0",
      })
      .end(req.method === "HEAD" ? undefined : JSON.stringify(body));
  if (path === "user") return send(user);
  if (path === "token") return send(session);
  if (mode === "fail" && path === "organization_members")
    return send({ code: "XX000", message: "fixture backend error" }, 500);
  if (path === "organization_members")
    return send([
      {
        org_id: orgId,
        user_id: userId,
        role: "admin",
        joined_at: "2026-01-01T00:00:00Z",
        organizations: org,
      },
    ]);
  if (path === "organizations") return send(req.headers.accept?.includes("object") ? org : [org]);
  if (mode === "dashboard-fail" && path === "leads")
    return send({ code: "XX000", message: "fixture read error" }, 500);
  if (path === "profiles")
    return send([{ id: userId, full_name: "Fixture User", avatar_url: null }]);
  if (path === "crm_access_ready") return send(true);
  return send([]);
});
process.env.SUPABASE_URL = "http://127.0.0.1:" + dbPort;
process.env.SUPABASE_PUBLISHABLE_KEY = "fixture-publishable";
process.env.SUPABASE_SERVICE_ROLE_KEY = "fixture-admin";
const app = (await import(pathToFileURL(resolve(root, "functions/__server.func/index.mjs")).href))
  .default;
const mime = {
  ".js": "application/javascript",
  ".css": "text/css",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://127.0.0.1:" + appPort);
    if (url.pathname.startsWith("/assets/") || url.pathname.endsWith(".png")) {
      const filename = resolve(root, "static", "." + url.pathname);
      const buffer = await readFile(filename);
      res
        .writeHead(200, { "content-type": mime[extname(filename)] ?? "application/octet-stream" })
        .end(buffer);
      return;
    }
    const body =
      req.method !== "GET" && req.method !== "HEAD"
        ? { body: Readable.toWeb(req), duplex: "half" }
        : {};
    const response = await app.fetch(
      new Request(url, { method: req.method, headers: req.headers, ...body }),
      { waitUntil() {} },
    );
    res.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body) Readable.fromWeb(response.body).pipe(res);
    else res.end();
  } catch (err) {
    console.error(err.name, err.message);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
});
const listen = (s, p) =>
  new Promise((resolve, reject) => s.once("error", reject).listen(p, "127.0.0.1", resolve));
await listen(db, dbPort);
await listen(server, appPort);
const browser = await chromium.launch({ channel: "chrome" });
try {
  for (const scenario of process.argv.slice(2).length
    ? process.argv.slice(2)
    : ["normal", "fail", "hang"]) {
    mode = scenario === "recovery" ? "fail" : scenario;
    for (const key of Object.keys(counts)) delete counts[key];
    const ctx = await browser.newContext();
    await ctx.route("**/*", (r) =>
      new URL(r.request().url()).hostname === "127.0.0.1" ? r.continue() : r.abort(),
    );
    if (scenario !== "fresh")
      await ctx.addInitScript(
        ({ session, orgId }) => {
          localStorage.setItem("sb-127-auth-token", JSON.stringify(session));
          localStorage.setItem("servn_active_org_id", orgId);
        },
        { session: scenario === "expired" ? { ...session, expires_at: 1 } : session, orgId },
      );
    await ctx.routeWebSocket("**/realtime/v1/websocket**", (ws) => {
      ws.onMessage((raw) => {
        const data = JSON.parse(typeof raw === "string" ? raw : raw.toString());
        const arr = Array.isArray(data);
        const [join, ref, topic, event, payload] = arr
          ? data
          : [data.join_ref, data.ref, data.topic, data.event, data.payload];
        if (event === "phx_leave" || event === "heartbeat" || event === "phx_join") {
          const response = {
            status: "ok",
            response: {
              postgres_changes: (payload?.config?.postgres_changes ?? []).map((c, id) => ({
                ...c,
                id: id + 1,
              })),
            },
          };
          ws.send(
            JSON.stringify(
              arr
                ? [join, ref, topic, "phx_reply", response]
                : { join_ref: join, ref, topic, event: "phx_reply", payload: response },
            ),
          );
        }
      });
    });
    const page = await ctx.newPage();
    const latency = Number(process.env.CRM_FIXTURE_BROWSER_LATENCY_MS ?? 0);
    if (latency > 0) {
      const cdp = await ctx.newCDPSession(page);
      await cdp.send("Network.enable");
      await cdp.send("Network.emulateNetworkConditions", {
        offline: false,
        latency,
        downloadThroughput: 200_000,
        uploadThroughput: 93_750,
      });
    }
    const requests = [],
      errors = [],
      timings = [];
    page.on("request", (req) => {
      if (new URL(req.url()).pathname.includes("_serverFn"))
        requests.push(new URL(req.url()).pathname);
    });
    page.on("response", (res) => {
      if (new URL(res.url()).pathname.includes("_serverFn"))
        timings.push({ status: res.status(), server: res.headers()["server-timing"] ?? null });
    });
    page.on("pageerror", (e) => errors.push(e.name + ": " + e.message.slice(0, 180)));
    const route = scenario === "overview" ? "/dashboard?tab=overview" : "/dashboard";
    await page.goto("http://127.0.0.1:" + appPort + route, {
      waitUntil: "domcontentloaded",
    });
    let outcome = "still loading",
      ms = null;
    try {
      if (scenario === "fresh") {
        await page.waitForURL("**/auth");
        outcome = "Sign-in";
        ms = await page.evaluate(() => Math.round(performance.now()));
      } else if (scenario === "dashboard-fail") {
        await page.getByText("Could not load the dashboard operations data.").waitFor();
        outcome = "Dashboard retry available";
        ms = await page.evaluate(() => Math.round(performance.now()));
      } else if (scenario === "overview") {
        await page.getByRole("heading", { name: "Household outreach", exact: true }).waitFor();
        outcome = "Sales Performance";
        ms = await page.evaluate(() => Math.round(performance.now()));
      } else {
        const status = page
          .getByRole("heading", {
            name: /Dashboard|No workspace assigned|Unable to load workspace/,
            exact: true,
          })
          .first();
        await status.waitFor({ timeout: scenario === "hang" ? 23000 : 9500 });
        outcome = await status.innerText();
        ms = await page.evaluate(() => Math.round(performance.now()));
      }
    } catch {}
    await page.waitForTimeout(scenario === "idle" ? 32_000 : 2000);
    let recovered = null;
    if (scenario === "recovery" && outcome === "Unable to load workspace") {
      mode = "normal";
      const started = performance.now();
      await page.getByRole("button", { name: "Retry", exact: true }).click();
      await page.getByRole("heading", { name: "Dashboard", exact: true }).waitFor();
      recovered = Math.round(performance.now() - started);
    }
    let warm = null;
    if (scenario === "warm" && outcome === "Dashboard") {
      await page.locator('a[href="/tasks"]:visible').first().click();
      await page.waitForURL("**/tasks");
      const before = requests.length;
      const started = performance.now();
      await page.locator('a[href="/dashboard"]:visible').first().click();
      await page.getByRole("heading", { name: "Dashboard", exact: true }).waitFor();
      const elapsed = Math.round(performance.now() - started);
      await page.waitForTimeout(500);
      warm = { ms: elapsed, requests: requests.length - before };
    }
    const completions = await page.evaluate(() =>
      performance
        .getEntriesByType("resource")
        .filter((entry) => new URL(entry.name).pathname.includes("_serverFn"))
        .map((entry) => ({
          duration: Math.round(entry.duration),
          finished: Math.round(entry.startTime + entry.duration),
        })),
    );
    const scripts = await page.evaluate(() =>
      performance
        .getEntriesByType("resource")
        .filter((entry) => entry.name.endsWith(".js"))
        .map((entry) => ({
          name: new URL(entry.name).pathname.split("/").at(-1),
          bytes: entry.decodedBodySize,
        })),
    );
    console.log(
      JSON.stringify({
        scenario,
        outcome,
        ms,
        warm,
        recovered,
        client: completions.map((entry) => entry.duration),
        lastServerFunctionMs: completions.at(-1)?.finished ?? null,
        jsBytes: scripts.reduce((sum, script) => sum + script.bytes, 0),
        dashboardLoadedSalesModule: scripts.some(
          (script) => script.name.startsWith("household-sales-") && script.bytes > 10_000,
        ),
        timings,
        serverFunctions: requests.length,
        duplicateCalls: requests.length - new Set(requests).size,
        dbCalls: { ...counts },
        pageErrors: errors,
      }),
    );
    if (process.env.CRM_FIXTURE_ASSERT === "1") {
      const expected = {
        fresh: "Sign-in",
        overview: "Sales Performance",
        fail: "Unable to load workspace",
        recovery: "Unable to load workspace",
        hang: "Unable to load workspace",
        "dashboard-fail": "Dashboard retry available",
      };
      assert.equal(outcome, expected[scenario] ?? "Dashboard");
      assert.deepEqual(errors, []);
      if (scenario === "normal") assert.equal(requests.length - new Set(requests).size, 0);
      if (scenario === "overview")
        assert(
          scripts.some(
            (script) => script.name.startsWith("household-sales-") && script.bytes > 10_000,
          ),
        );
      if (scenario === "recovery") assert.equal(typeof recovered, "number");
    }
    await ctx.close();
  }
} finally {
  await browser.close();
  server.closeAllConnections();
  db.closeAllConnections();
  server.close();
  db.close();
}
