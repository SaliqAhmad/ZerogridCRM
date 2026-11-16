// Local component QA with synthetic data. No Supabase requests or CRM writes.
// Install the optional test runtime: npm install --prefix tmp/mobile-qa --no-save playwright-core
import { createServer } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { chromium } from "../tmp/mobile-qa/node_modules/playwright-core/index.mjs";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve, basename } from "node:path";
import assert from "node:assert/strict";
const root = resolve("tmp/mobile-qa");
mkdirSync(root, { recursive: true });
const session = {
  userId: "qa-user",
  email: "qa@example.invalid",
  fullName: "Mobile QA",
  avatarPath: null,
  memberships: [
    {
      org_id: "qa-org",
      role: "admin",
      name: "ZeroGrid",
      slug: "zerogrid",
      logo_url: null,
      status: "active",
      theme: null,
      permissions: [
        "inbox.view",
        "leads.view",
        "leads.edit",
        "proposals.view",
        "team.view",
        "settings.view",
        "api_keys.manage",
      ],
    },
  ],
};
const values = {
  getSessionSummary: session,
  getInboxCount: { count: 12 },
  getMyTaskCount: { count: 3, unread: 1 },
  listWorkspaceNotifications: { notifications: [], unread: 0 },
  searchWorkspace: [],
  loadChatWorkspace: {
    rooms: [{ id: "qa-general-room", name: "General" }],
    people: [],
    unavailable: false,
  },
  listChatMessages: { messages: [], nextBefore: null },
};
const plugin = {
  name: "synthetic-crm-data",
  enforce: "pre",
  resolveId(id) {
    if (id.endsWith(".functions")) return "\0qa-functions:" + id;
    if (id === "@tanstack/react-start") return "\0qa-start";
    if (id === "@tanstack/react-router") return "\0qa-router";
    if (/(?:^|\/)integrations\/supabase\/client(?:\.ts)?$/.test(id.replaceAll("\\", "/")))
      return "\0qa-supabase";
  },
  load(id) {
    if (id === "\0qa-start") return "export const useServerFn = fn => fn;";
    if (id === "\0qa-router")
      return `import React from 'react'; export const Link=({to,search,params,...props})=>React.createElement('a',{...props,href:to});export const useNavigate=()=>()=>{};export const useRouterState=({select})=>select({location:{pathname:'/leads'}});`;
    if (id === "\0qa-supabase")
      return `const channel={on(){return this},subscribe(){return this}};export const supabase={channel:()=>channel,removeChannel(){},auth:{signOut:async()=>{}},storage:{from:()=>({getPublicUrl:()=>({data:{publicUrl:''}})})}};`;
    if (id.startsWith("\0qa-functions:")) {
      const file = resolve("src/lib", basename(id) + ".ts");
      const names = [
        ...readFileSync(file, "utf8").matchAll(/export (?:const|async function|function) (\w+)/g),
      ].map((m) => m[1]);
      return (
        `const values=${JSON.stringify(values)};` +
        names.map((n) => `export const ${n}=async()=>values[${JSON.stringify(n)}]??{};`).join("\n")
      );
    }
  },
};
writeFileSync(
  resolve(root, "index.html"),
  '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/fixture.tsx"></script></body></html>',
);
writeFileSync(
  resolve(root, "fixture.tsx"),
  `
import React from 'react';import {createRoot} from 'react-dom/client';import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import '@/styles.css';
import {WorkspaceShell,PageHeader,useWorkspace} from '@/components/app/workspace';
import {Table,TableBody,TableHeader,TableRow,TableHead,TableCell} from '@/components/ui/table';
import {Dialog,DialogTrigger,DialogContent,DialogTitle,DialogDescription,DialogFooter} from '@/components/ui/dialog';
import {Button} from '@/components/ui/button';import {Input} from '@/components/ui/input';
import {IncomeQualification} from '@/components/app/income-qualification';
import {ChatWorkspace} from '@/components/app/chat';
import {DashboardOverviewMetrics} from '@/components/app/dashboard-overview-metrics';
const mode=new URLSearchParams(location.search).get('mode');
function ContextProbe(){useWorkspace();window.__crmContextRenders=(window.__crmContextRenders||0)+1;return null;}
function App(){return <QueryClientProvider client={new QueryClient()}><WorkspaceShell><ContextProbe/>{mode==='chat'?<ChatWorkspace orgId="qa-org" userId="qa-user" initialRoom="qa-general-room"/>:<>
<PageHeader title="Households and property estimates" description="Synthetic mobile layout checks" action={<><Button>Assign household</Button><Button variant="outline">Archive selected</Button></>}/>
<div className="space-y-4 p-4 md:p-8">
{mode==='dashboard'?<DashboardOverviewMetrics totals={{pipelineValue:12345678,wonValue:3456,leads:123,open:120,won:2,lost:1,newLast30:22,winRate:67,avgDealValue:1728}}/>:<>
<Table mobileLayout="cards"><TableHeader><TableRow><TableHead><input type="checkbox" aria-label="Select all"/></TableHead>{['Name','Contact','Status','Stage','Owner','Actions'].map(x=><TableHead key={x}>{x}</TableHead>)}</TableRow></TableHeader><TableBody>{[1,2].map(n=><TableRow key={n}><TableCell><input type="checkbox" aria-label={'Select '+n}/></TableCell><TableCell><a href="#detail">A household with a long name and a long address</a></TableCell><TableCell>averylongemailaddresswithoutspaces@example.invalid</TableCell><TableCell>Qualified</TableCell><TableCell>Send Signed Proposal and Disclosure to HPC</TableCell><TableCell>Salesperson Name</TableCell><TableCell><Button size="sm">Open household</Button></TableCell></TableRow>)}</TableBody></Table>
<IncomeQualification zip="02118" town="BOSTON"/>
<Dialog><DialogTrigger asChild><Button>Open long form</Button></DialogTrigger><DialogContent><DialogTitle>Edit household</DialogTitle><DialogDescription>Long form viewport check</DialogDescription><div className="grid gap-4 sm:grid-cols-2">{Array.from({length:20},(_,n)=><label key={n}>Field {n+1}<Input aria-label={'Field '+n}/></label>)}</div><DialogFooter><Button>Save changes</Button></DialogFooter></DialogContent></Dialog>
</>}
</div></>}</WorkspaceShell></QueryClientProvider>}
createRoot(document.getElementById('root')).render(<App/>);
`,
);
const server = await createServer({
  configFile: false,
  root,
  publicDir: resolve("public"),
  plugins: [plugin, react(), tailwind()],
  resolve: { alias: { "@": resolve("src") } },
  server: { host: "127.0.0.1", port: 5187, strictPort: true, fs: { allow: [resolve(".")] } },
  cacheDir: resolve("node_modules/.vite/mobile-qa"),
  // The fixture root has its own optional QA install, so refresh inherited app dependencies.
  optimizeDeps: { force: true },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({
    executablePath:
      process.env.CRM_QA_BROWSER || "C:/Program Files/Google/Chrome/Application/chrome.exe",
    headless: true,
  });
  const page = await browser.newPage();
  await page.route("**/*", (route) =>
    new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort(),
  );
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const viewports = [
    [320, 568],
    [360, 640],
    [375, 667],
    [390, 844],
    [414, 896],
    [640, 360],
    [768, 1024],
    [1024, 768],
    [1440, 900],
  ];
  for (const [width, height] of viewports) {
    await page.setViewportSize({ width, height });
    for (const mode of ["records", "dashboard", "chat"]) {
      await page.goto("http://127.0.0.1:5187/?mode=" + mode);
      await page.locator("#workspace-content").waitFor();
      if (mode === "chat")
        await page.getByRole("textbox", { name: "Message General", exact: true }).waitFor();
      else await page.getByRole("heading", { name: "Households and property estimates" }).waitFor();
      const overflow = await page
        .locator("#workspace-content")
        .evaluate((el) => ({ width: el.clientWidth, scroll: el.scrollWidth }));
      assert(overflow.scroll <= overflow.width + 1, JSON.stringify({ mode, width, overflow }));
      if (mode === "chat") {
        const composer = await page
          .getByRole("textbox", { name: "Message General", exact: true })
          .boundingBox();
        assert(composer.y + composer.height <= height + 1, "Chat composer clipped");
      }
      if (mode === "records") {
        if (width < 768) {
          const menu = page.getByRole("button", { name: "Open workspace navigation" });
          const contextRenders = await page.evaluate(() => window.__crmContextRenders);
          await menu.click();
          await page.getByRole("dialog", { name: "Workspace navigation" }).waitFor();
          assert(
            await page
              .getByRole("dialog")
              .getByRole("link", { name: "Leads", exact: true })
              .isVisible(),
          );
          await page.keyboard.press("Escape");
          await page.getByRole("dialog").waitFor({ state: "hidden" });
          assert(
            await menu.evaluate((el) => el === document.activeElement),
            "Menu trigger focus was not restored",
          );
          assert.equal(
            await page.evaluate(() => window.__crmContextRenders),
            contextRenders,
            "Navigation toggles should not invalidate workspace context",
          );
        }
        await page.getByRole("button", { name: "Open long form" }).click();
        const dialog = page.getByRole("dialog", { name: "Edit household" });
        const rect = await dialog.boundingBox();
        assert(
          rect.x >= 0 &&
            rect.x + rect.width <= width + 1 &&
            rect.y >= 0 &&
            rect.y + rect.height <= height + 1,
          "Dialog exceeds viewport",
        );
        await dialog.getByRole("button", { name: "Save changes" }).scrollIntoViewIfNeeded();
        assert(await dialog.getByRole("button", { name: "Save changes" }).isVisible());
        await page.keyboard.press("Escape");
      }
    }
    console.log(
      "PASS " +
        width +
        "x" +
        height +
        ": records, income chart, dashboard, navigation, dialog and chat",
    );
  }
  assert.deepEqual(errors, []);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("http://127.0.0.1:5187/?mode=records");
  await page.getByRole("heading", { name: "Households and property estimates" }).waitFor();
  await page.screenshot({ path: resolve(root, "mobile-records.png") });
  console.log(
    "Synthetic component viewport checks passed; live authentication, GIS and device keyboards require separate acceptance checks.",
  );
} finally {
  await browser?.close();
  await server.close();
}
