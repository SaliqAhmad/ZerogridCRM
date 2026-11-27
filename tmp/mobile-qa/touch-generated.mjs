// Local component QA with synthetic data. No Supabase requests or CRM writes.
// Install the optional test runtime: npm install --prefix tmp/mobile-qa --no-save playwright-core
import { build } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { chromium, devices } from "./node_modules/playwright-core/index.mjs";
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
        "leads.create",
        "leads.delete",
        "proposals.view",
        "proposals.create",
        "inbox.qualify",
        "team.view",
        "settings.view",
        "api_keys.manage",
      ],
    },
  ],
};
const explorerParcels = ["Gas", "Oil", "Unknown"].map((label, index) => ({
  type: "Feature",
  id: index + 1,
  geometry: {
    type: "Polygon",
    coordinates: [
      [
        [-71.35 + index * 0.002, 42.6],
        [-71.349 + index * 0.002, 42.6],
        [-71.349 + index * 0.002, 42.601],
        [-71.35 + index * 0.002, 42.6],
      ],
    ],
  },
  properties: {
    objectId: index + 1,
    key: "qa-" + index,
    footprint: "footprint-" + index,
    address: label + " Test Street",
    town: "Chelmsford",
    townId: 56,
    street: "Test Street",
    category: index === 1 ? "commercial" : "residential",
    useDescription: "Single family",
    propertyId: "test-" + index,
    assessedValue: 250000,
    yearBuilt: 1940,
    lotSize: 0.25,
    lotUnits: "A",
    units: 1,
    zip: "01824",
    residentialArea: 1200,
  },
}));
const values = {
  listSalesHouseholds: {rows:[{id:'qa-household',name:'Mobile Household',address:'123 Test Street',assigned_to:'qa-user',owner:{name:'QA Salesperson'},outreach_status:'not_contacted',is_prelead:true}],total:1},
  listMyTasks: {overdue:[{"id":"qa-task","title":"Call back about the installation estimate","lead_id":"qa-household","lead_name":"Mobile Household","due_date":"2026-11-17","status":"open","assignee_ids":["qa-user"]}],today:[],upcoming:[]},
  listLeadTasks: {tasks:[{"id":"qa-task","title":"Call back about the installation estimate","lead_id":"qa-household","lead_name":"Mobile Household","due_date":"2026-11-17","status":"open","assignee_ids":["qa-user"]}],unavailable:false},
  getLead: {lead:{id:'qa-household',name:'Mobile Household',status:'qualified',service_type:'hvac',source:'website',created_at:'2026-11-17T12:00:00Z'},workflow:{installation_stage:'not_started',stage_history:[]},stages:[],notes:[],activities:[],workflowOptions:[]},
  listLeads: {
    total: 26,
    leads: Array.from({ length: 25 }, (_, index) => ({
      id: `qa-inquiry-${index + 1}`,
      name: `Inquiry ${index + 1}`,
      address: `${index + 1} Pilot Street, Chelmsford`,
      status: "new",
      created_at: "2026-11-16",
    })),
  },
  queryParcels: {
    collection: { type: "FeatureCollection", features: explorerParcels },
    retrievedAt: "2026-11-16",
    truncated: false,
  },
  listParcelFuels: {
    unavailable: false,
    rows: [
      { parcel_key: "qa-0", fuel: "gas", checked_at: "2026-11-16" },
      { parcel_key: "qa-1", fuel: "oil", checked_at: "2026-11-16" },
    ],
  },
  listPropertyProspects: { unavailable: false, prospects: [], total: 0 },
  getPropertyProspect: { prospect: null },
  getParcelAssessorRecord: { status: "unmatched" },
  checkParcelFuels: { rows: [], unavailableCount: 1 },
  listMembers: ["A", "B"].map((name) => ({
    id: name,
    user_id: name,
    role: "sales",
    role_name: "Sales",
    status: "active",
    joined_at: "2026-11-01",
    full_name: "Salesperson " + name,
    email: name + "@example.invalid",
    permissions: ["leads.edit"],
  })),
  previewStreetAssignment: {
    label: "Pilot Street",
    fingerprint: "a".repeat(64),
    count: 11,
    assigned: 1,
    unitReview: 1,
    converted: 1,
    ambiguous: 0,
    archived: 0,
    sample: [{ address: "10 Pilot Street", unit: "single" }],
  },
  assignStreetHouseholds: { count: 11 },
  getPropertyAssignments: [],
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
    if (id === "./parcel-map") return "\0qa-map";
    if (id.endsWith(".functions")) return "\0qa-functions:" + id;
    if (id === "@tanstack/react-start") return "\0qa-start";
    if (id === "@tanstack/react-router") return "\0qa-router";
    if (/(?:^|\/)integrations\/supabase\/client(?:\.ts)?$/.test(id.replaceAll("\\", "/")))
      return "\0qa-supabase";
  },
  load(id) {
    if (id === "\0qa-map")
      return `import React,{useEffect} from 'react'; export default function MapFixture(props){useEffect(()=>{props.onViewport([-71.36,42.59,-71.34,42.61],16);window.qaPanExplorer=()=>props.onViewport([-71.35,42.59,-71.33,42.61],16)},[props.onViewport]); return React.createElement('div',{'data-testid':'explorer-map','data-visible':props.collection.features.map(f=>f.properties.address).join('|'),'data-colors':JSON.stringify(props.parcelColors||{}),'data-filter-bounds':JSON.stringify(props.filterBounds),'data-focus-key':props.focus?.properties.key,style:{height:'100%'}});}`;
    if (id === "\0qa-start") return "export const useServerFn = fn => fn;";
    if (id === "\0qa-router")
      return `import React from 'react'; export const Link=({to,search,params,...props})=>React.createElement('a',{...props,href:to+(search?'?'+new URLSearchParams(search):'')});export const createFileRoute=()=>options=>({...options,useParams:()=>({leadId:'qa-household'}),useSearch:()=>({view:location.search.includes('inbox-map')?'properties':location.search.includes('inbox-assigned')?'assigned':'inquiries'})});export const useLocation=({select})=>select({hash:""});export const useNavigate=()=>()=>{};export const useRouterState=({select})=>select({location:{pathname:'/leads'}});`;
    if (id === "\0qa-supabase")
      return `const channel={on(){return this},subscribe(){return this}};export const supabase={channel:()=>channel,removeChannel(){},auth:{signOut:async()=>{}},storage:{from:()=>({getPublicUrl:()=>({data:{publicUrl:''}})})}};`;
    if (id.startsWith("\0qa-functions:")) {
      const file = resolve("src/lib", basename(id) + ".ts");
      const names = [
        ...readFileSync(file, "utf8").matchAll(/export (?:const|async function|function) (\w+)/g),
      ].map((m) => m[1]);
      return (
        `const values=${JSON.stringify(values)};` +
        names
          .map((n) => {
            if (n === "previewStreetAssignment")
              return `export const ${n}=async({data,signal})=>{ window.qaStreetRequest=data; if(data.objectId && !window.qaPreviewAttempt) { window.qaPreviewAttempt=true; window.qaPreviewSignal=signal; await new Promise((_,reject)=>{window.qaTimeoutPreview=()=>reject(new Error('The operation was aborted due to timeout')); signal.addEventListener('abort',()=>reject(signal.reason),{once:true});}); } return values.previewStreetAssignment; };`;
            if (n === "assignStreetHouseholds")
              return `export const ${n}=async({data})=>{ window.qaStreetRequest=data; if(data.objectId && !window.qaSaveAttempt) { window.qaSaveAttempt=true; await new Promise((_,reject)=>{window.qaRejectSave=()=>reject(new Error('Street assignment was not saved'));}); } return values.assignStreetHouseholds; };`;
            if (n === "assignSalesHouseholds")
              return "export const assignSalesHouseholds=async({data})=>{ window.qaAssignment=data; return {ok:true}; };";
            if (n === "getPropertyAssignments")
              return "export const getPropertyAssignments=async()=>window.qaAssignment ? [{id:'qa-household',property_unit:'single',is_prelead:true,status:'new',assigned_to:window.qaAssignment.owners[0],owner:{name:'Salesperson '+window.qaAssignment.owners[0],avatarPath:null}}] : [];";
            if (n === "listLeads")
              return "export const listLeads=async()=>{ const removed=window.qaDeletedInquiries??[]; return {total:values.listLeads.total-removed.length,leads:values.listLeads.leads.filter(row=>!removed.includes(row.id))}; };";
            if (n === "listArchivedLeads")
              return "export const listArchivedLeads=async()=>{ const rows=values.listLeads.leads.filter(row=>window.qaDeletedInquiries?.includes(row.id)); return {rows,total:rows.length}; };";
            if (n === "bulkCrmAction")
              return "export const bulkCrmAction=async({data})=>{ const ids=data.targets.map(({id})=>id); window.qaDeletedInquiries=data.action==='archive'?ids:(window.qaDeletedInquiries??[]).filter(id=>!ids.includes(id)); return {count:ids.length}; };";
            if (n === "getSessionSummary")
              return "export const getSessionSummary=async()=>{ const session=values.getSessionSummary; return /mode=(new-lead|explorer-sales)/.test(location.search)?{...session,userId:'33333333-3333-4333-8333-333333333333',memberships:session.memberships.map(m=>({...m,role:'sales'}))}:session; };";
            if (n === "filterMapPropertyAssignments")
              return "export const filterMapPropertyAssignments=async({data})=>{ window.qaCrmFilter=data;const assignments={'qa-0':['A','prelead'],'qa-1':['B','lead']};const owner=data.owner==='mine'?'A':data.owner;return {keys:data.keys.filter(k=>{const row=assignments[k];return row?(owner==='all'||owner===row[0])&&(data.stage==='all'||data.stage===row[1]):owner==='unassigned'&&data.stage==='all';})}; };";
            if (n === "listAssignedMapProperties")
              return "export const listAssignedMapProperties=async({data})=>{window.qaAssignmentRequest=data;const gas=values.queryParcels.collection.features[0];const remote={...gas,properties:{...gas.properties,key:'qa-remote',footprint:'remote',objectId:44,address:'Remote Test Property'},geometry:{...gas.geometry,coordinates:gas.geometry.coordinates.map(r=>r.map(([x,y])=>[x-1,y]))}};return data.stage==='lead'?{parcels:[],records:[],geometryUnavailable:false}:{parcels:[gas,remote],records:[{id:'remote',name:'Remote assignment',isPrelead:true,followupDue:true,parcelKeys:['qa-remote']},{id:'gas',name:'Local assignment',isPrelead:true,followupDue:false,parcelKeys:['qa-0']},{id:'unmapped',name:'Unmapped assignment',isPrelead:true,followupDue:false,parcelKeys:[]}],geometryUnavailable:false};};";
            if (n === "queryParcels")
              return "export const queryParcels=async({data})=>data.query.mode==='search'?{...values.queryParcels,scope:{kind:'street',label:'QA Street, Chelmsford',footprints:values.queryParcels.collection.features.map(f=>f.properties.footprint)}}:values.queryParcels;";
            if (n === "createLead")
              return "export const createLead=async({data})=>{ if(!window.qaLeadAttempt){ window.qaLeadAttempt=true; throw new Error('Your workspace access does not allow you to create this lead.'); } window.qaCreatedLead=data.lead; return {id:'qa-new-lead'}; };";
            return `export const ${n}=async()=>values[${JSON.stringify(n)}]??{};`;
          })
          .join("\n")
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
import {PropertyEstimateSummary} from '@/components/app/property-estimate-summary';
import PropertyExplorer from '@/components/app/property-explorer';
import {Route as TaskRoute} from '@/routes/_authenticated/tasks';
import {Route as LeadRoute} from '@/routes/_authenticated/leads/$leadId';
import {Route as LeadsRoute} from '@/routes/_authenticated/leads/index';
import {AssignedHouseholds,AssignExplorerHousehold} from '@/components/app/household-sales';
import {AssignStreet} from '@/components/app/assign-street';
import {IncomeQualification} from '@/components/app/income-qualification';
import {ChatWorkspace} from '@/components/app/chat';
import {DashboardOverviewMetrics} from '@/components/app/dashboard-overview-metrics';
import {Route as InboxRoute} from '@/routes/_authenticated/inbox';
import {NewLeadDialog} from '@/components/app/leads-ui';
const mode=new URLSearchParams(location.search).get('mode');
function ContextProbe(){useWorkspace();window.__crmContextRenders=(window.__crmContextRenders||0)+1;return null;}
function PropertyActions(){const [basket,setBasket]=React.useState([]);return <AssignExplorerHousehold property={{key:"qa-parcel",objectId:1,address:"10 Pilot Street",street:"PILOT ST",town:"CHELMSFORD",townId:56,footprint:"qa-footprint",category:"residential",units:1,useDescription:"Single Family"}} basket={basket} setBasket={setBasket}/>;}
function App(){return <QueryClientProvider client={new QueryClient()}><WorkspaceShell><ContextProbe/>{mode==='households'?<AssignedHouseholds/>:mode==='tasks'?<TaskRoute.component/>:mode==='lead'?<LeadRoute.component/>:mode==='leads'?<LeadsRoute.component/>:mode?.startsWith('inbox-')?<InboxRoute.component/>:mode==='new-lead'?<NewLeadDialog orgId="qa-org"/>:mode==='inquiries'?<InboxRoute.component/>:mode?.startsWith('explorer')?<div className="flex flex-col" style={{height:800}}><PropertyExplorer/></div>:mode==='chat'?<ChatWorkspace orgId="qa-org" userId="qa-user" initialRoom="qa-general-room"/>:<>
<PageHeader title="Households and property estimates" description="Synthetic mobile layout checks" action={<><Button>Assign household</Button><Button variant="outline">Archive selected</Button></>}/>
<div className="space-y-4 p-4 md:p-8">
{mode==='dashboard'?<DashboardOverviewMetrics totals={{pipelineValue:12345678,wonValue:3456,leads:123,open:120,won:2,lost:1,newLast30:22,winRate:67,avgDealValue:1728}}/>:<>
<Table mobileLayout="cards"><TableHeader><TableRow><TableHead><input type="checkbox" aria-label="Select all"/></TableHead>{['Name','Contact','Status','Stage','Owner','Actions'].map(x=><TableHead key={x}>{x}</TableHead>)}</TableRow></TableHeader><TableBody>{[1,2].map(n=><TableRow key={n}><TableCell><input type="checkbox" aria-label={'Select '+n}/></TableCell><TableCell><a href="#detail">A household with a long name and a long address</a></TableCell><TableCell>averylongemailaddresswithoutspaces@example.invalid</TableCell><TableCell>Qualified</TableCell><TableCell>Send Signed Proposal and Disclosure to HPC</TableCell><TableCell>Salesperson Name</TableCell><TableCell><Button size="sm">Open household</Button></TableCell></TableRow>)}</TableBody></Table>
<PropertyEstimateSummary property={{residentialArea:2426,yearBuilt:1942,useDescription:"Single Family Residential"}} assessor={{status:"found",record:{sections:[{title:"Building 1",headers:[],rows:[["Total Rooms","8"],["Bedrooms","3"]]}]}}}/>
<PropertyActions/>
<AssignStreet town="Chelmsford" street="Pilot Street"/>
<IncomeQualification zip="02118" town="BOSTON"/>
<Dialog><DialogTrigger asChild><Button>Open long form</Button></DialogTrigger><DialogContent><DialogTitle>Edit household</DialogTitle><DialogDescription>Long form viewport check</DialogDescription><div className="grid gap-4 sm:grid-cols-2">{Array.from({length:20},(_,n)=><label key={n}>Field {n+1}<Input aria-label={'Field '+n}/></label>)}</div><DialogFooter><Button>Save changes</Button></DialogFooter></DialogContent></Dialog>
</>}
</div></>}</WorkspaceShell></QueryClientProvider>}
createRoot(document.getElementById('root')).render(<App/>);
`,
);

const out = resolve(root, 'touch-dist');
await build({configFile:false,root,publicDir:false,plugins:[plugin,react(),tailwind()],resolve:{alias:{'@':resolve('src')}},build:{outDir:out}});
let browser, exitFixture;
try {

  browser = await chromium.launch({
    executablePath:
      process.env.CRM_QA_BROWSER || "C:/Program Files/Google/Chrome/Application/chrome.exe",
    headless: true,
  });
  const page = await browser.newPage();

  const serve = async route => {
    const url = new URL(route.request().url());
    if(url.hostname !== 'crm-preview.test') return route.abort();
    const file = url.pathname === '/' ? '/index.html' : url.pathname;
    if(!/\.(html|js|css)$/.test(file)) return route.fulfill({status:404});
    return route.fulfill({path:out+file});
  };
  await page.route('**/*', serve);
  const errors = []; page.setDefaultTimeout(7000);
  for (const model of ['iPhone 13', 'Pixel 7']) {
    const { defaultBrowserType, ...profile } = devices[model];
    const touch = await browser.newPage(profile);
    touch.setDefaultTimeout(8000);
    const touchErrors = [];
    touch.on('pageerror',error=> touchErrors.push(error.message));
    await touch.route('**/*', serve);
    await touch.goto('https://crm-preview.test/?mode=explorer-sales');
    const review = touch.getByRole('navigation',{name:'Assigned household navigation'});
    await review.getByRole('button',{name:'Start review',exact:true}).tap();
    await review.getByText('Follow-up due',{exact:true}).waitFor();
    const sheet = touch.getByRole('complementary',{name:'Property details and results'});
    await sheet.getByRole('heading',{name:'Remote Test Property'}).waitFor();
    const [sheetBox,reviewBox] = await Promise.all([sheet.boundingBox(),review.boundingBox()]);
    assert(reviewBox.y + reviewBox.height <= sheetBox.y);
    await review.getByRole('button',{name:'Next household'}).tap();
    await sheet.getByRole('heading',{name:'Gas Test Street'}).waitFor();
    assert(await touch.evaluate(() => document.documentElement.scrollWidth === innerWidth));
    await touch.goto('https://crm-preview.test/?mode=households');
    await touch.getByRole('heading',{name:'Mobile Household'}).waitFor();
    await touch.getByRole('button',{name:'Record outreach'}).tap();
    await touch.getByRole('dialog').waitFor();
    await touch.goto('https://crm-preview.test/?mode=tasks');
    const row = touch.getByRole('listitem').filter({hasText:'Call back about the installation estimate'});
    await row.waitFor();
    assert.equal(await touch.getByText('Upcoming', {exact:false}).filter({visible:true}).count(),0);
    await row.getByRole('button',{name:'Edit task'}).tap();
    await touch.getByRole('dialog',{name:'Edit task'}).waitFor();
    await touch.goto('https://crm-preview.test/?mode=lead');
    await touch.getByRole('button',{name:'Activity & tasks',exact:true}).tap();
    await touch.getByText('Activity timeline',{exact:true}).waitFor().catch(async error=> {
      console.log(model, await touch.evaluate(()=>[document.activeElement?.outerHTML.slice(0,180),[...document.querySelectorAll('[role="tab"],[role="tabpanel"]')].map(x=>[x.textContent.slice(0,140),x.getAttribute('data-state'),x.hidden]),document.body.innerText.slice(0,1800)]));
      throw error;
    });
    assert.equal(await touch.getByRole('tab',{name:'Activity & tasks'}).getAttribute('aria-selected'),'true');
    assert(await touch.evaluate(() => document.documentElement.scrollWidth === innerWidth));
    await touch.goto('https://crm-preview.test/?mode=leads');
    const filters = touch.getByRole('combobox',{name:'Installation stage'});
    await filters.tap();
    await touch.getByRole('option',{name:'All installation stages',exact:true}).tap();
    await touch.getByRole('button',{name:'New lead', exact:true}).tap();
    await touch.getByRole('dialog',{name:'New lead'}).waitFor();
    assert.deepEqual(touchErrors, []);
    await touch.close();
    console.log('PASS touch households, follow-ups, Lead actions and Explorer on Chrome with ' + model + ' profile');
  }
  const small = await browser.newPage({viewport:{width:320,height:568},isMobile:true,hasTouch:true});
  await small.route('**/*', serve);
  await small.goto('https://crm-preview.test/?mode=inbox-map');
  const shortMap = small.getByTestId('explorer-map');
  await shortMap.waitFor();
  assert((await shortMap.boundingBox()).height > 220);
  const shortNav = small.getByRole('navigation',{name:'Pre-Leads workspace'});
  assert(await shortNav.evaluate(el => el.scrollWidth > el.clientWidth && el.clientHeight < 58));
  await small.goto('https://crm-preview.test/?mode=inbox-assigned');
  await small.getByRole('heading',{name:'Mobile Household'}).waitFor();
  const currentTab = shortNav.getByRole('link',{name:'Households',exact:true});
  await currentTab.waitFor();
  await small.waitForFunction(() => {
    const nav = document.querySelector('nav[aria-label="Pre-Leads workspace"]');
    const active = nav.querySelector('[aria-current="page"]');
    return active.getBoundingClientRect().right <= nav.getBoundingClientRect().right + 1;
  }, null, {timeout:3000}).catch(async error => {
    console.log(await shortNav.evaluate(el=>[el.scrollLeft,el.clientWidth,el.scrollWidth,[...el.children].map(c=>[c.innerText,c.getAttribute('aria-current'),c.offsetWidth,c.getBoundingClientRect().right])]));
    throw error;
  });
  await small.close();
  console.log('PASS Pre-Leads navigation and map at 320 x 568');
  await page.setViewportSize({width:1440,height:900});
  await page.goto('https://crm-preview.test/?mode=lead');
  await page.getByRole('heading',{name:'Mobile Household'}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Activity & tasks',exact:true}).count(),0);
  await page.getByRole('tab',{name:'Activity & tasks'}).click();
  await page.getByText('Activity timeline',{exact:true}).waitFor();
  await page.goto('https://crm-preview.test/?mode=tasks');
  await page.getByText('Call back about the installation estimate',{exact:true}).waitFor();
  assert(await page.getByText('Upcoming',{exact:false}).filter({visible:true}).first().isVisible());
  await page.goto('https://crm-preview.test/?mode=explorer-sales');
  await page.getByRole('button',{name:'Start review',exact:true}).click();
  const desktopSheet = page.getByRole('complementary',{name:'Property details and results'});
  await desktopSheet.getByRole('heading',{name:'Remote Test Property'}).waitFor();
  const [desktopSheetBox, desktopMap] = await Promise.all([desktopSheet.boundingBox(),page.getByTestId('explorer-map').boundingBox()]);
  assert(desktopSheetBox.x >= desktopMap.x + desktopMap.width - 1);
  assert.deepEqual(errors, []);
  console.log('PASS desktop Lead actions, task groups and side-by-side Property Explorer');
  if (process.env.CRM_QA_TOUCH_ONLY) exitFixture = true;

  page.on("pageerror", (e) => errors.push(e.message));
  if (!exitFixture) {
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
  const newLeadOnly = Boolean(process.env.CRM_QA_NEW_LEAD_ONLY);
  for (const [width, height] of newLeadOnly ||
  process.env.CRM_QA_EXPLORER_ONLY ||
  process.env.CRM_QA_INQUIRIES_ONLY
    ? []
    : viewports) {
    await page.setViewportSize({ width, height });
    for (const mode of ["records", "dashboard", "chat"]) {
      await page.goto("https://crm-preview.test/?mode=" + mode);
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
        const summary = page.getByRole("region", { name: "Property at a glance" });
        await summary.getByText("2,426 sq ft", { exact: true }).waitFor();
        assert(await summary.getByText("Total rooms", { exact: true }).isVisible());
        const property = page.getByRole("region", { name: "Work on this property" });
        const assignProperty = property.getByRole("button", {
          name: "Assign to Sales",
          exact: true,
        });
        await assignProperty.focus();
        await page.keyboard.press("Enter");
        const assignment = page.getByRole("dialog", { name: "Assign household to Sales" });
        await assignment.getByRole("radio", { name: "Salesperson A" }).waitFor();
        await page.keyboard.press("Escape");
        await assignment.waitFor({ state: "hidden" });
        assert(await assignProperty.evaluate((el) => el === document.activeElement));
        await assignProperty.click();
        await assignment.getByRole("radio", { name: "Salesperson A" }).check();
        await assignment.getByRole("radio", { name: "Salesperson B" }).check();
        assert.equal(await assignment.getByRole("radio", { checked: true }).count(), 1);
        await assignment.getByRole("button", { name: "Confirm assignment" }).click();
        await assignment.waitFor({ state: "hidden" });
        await property.getByText("Salesperson B", { exact: true }).waitFor();
        assert.equal(
          await property.getByRole("link", { name: "Estimate property" }).getAttribute("href"),
          "/property-evaluation?inquiry=qa-household&from=properties",
        );
        const mapStreet = property.getByRole("button", { name: "Assign this street" });
        await mapStreet.focus();
        await page.keyboard.press("Enter");
        const mapStreetDialog = page.getByRole("dialog", { name: "Assign street households" });
        const loading = mapStreetDialog
          .getByRole("status")
          .filter({ hasText: "Loading street households" });
        await loading.waitFor();
        await page.emulateMedia({ reducedMotion: "no-preference" });
        const spinner = loading.locator(".lucide-loader-circle");
        await spinner.waitFor();
        assert.equal(await spinner.evaluate((el) => getComputedStyle(el).animationName), "spin");
        const firstTransform = await spinner.evaluate((el) => getComputedStyle(el).transform);
        await page.waitForFunction((previous) => {
          const icon = document.querySelector('[role="dialog"] .lucide-loader-circle');
          return icon && getComputedStyle(icon).transform !== previous;
        }, firstTransform);
        await page.emulateMedia({ reducedMotion: "reduce" });
        assert(await spinner.isVisible());
        assert.equal(
          await spinner.evaluate((el) => getComputedStyle(el).animationDuration),
          "2.5s",
        );
        const reducedTransform = await spinner.evaluate((el) => getComputedStyle(el).transform);
        await page.waitForFunction((previous) => {
          const icon = document.querySelector('[role="dialog"] .lucide-loader-circle');
          return icon && getComputedStyle(icon).transform !== previous;
        }, reducedTransform);
        await page.emulateMedia({ reducedMotion: "no-preference" });
        await page.waitForFunction(() => typeof window.qaTimeoutPreview === "function");
        await page.evaluate(() => window.qaTimeoutPreview());
        await mapStreetDialog
          .getByRole("alert")
          .getByText("The street data took too long to load", { exact: false })
          .waitFor();
        await mapStreetDialog.getByRole("button", { name: "Try again", exact: true }).click();
        await mapStreetDialog.getByText("Pilot Street", { exact: true }).waitFor();
        assert.deepEqual(await page.evaluate(() => window.qaStreetRequest), {
          objectId: 1,
          expectedFootprint: "qa-footprint",
          orgId: "qa-org",
        });
        await mapStreetDialog.getByText("Salesperson A", { exact: true }).click();
        await mapStreetDialog
          .getByRole("button", { name: "Assign 11 households", exact: true })
          .click();
        const assigning = mapStreetDialog.getByRole("button", { name: "Assigning street…" });
        await assigning.waitFor();
        assert(await assigning.isDisabled());
        await page.waitForFunction(() => typeof window.qaRejectSave === "function");
        await page.evaluate(() => window.qaRejectSave());
        await mapStreetDialog
          .getByRole("alert")
          .getByText("Assignment could not be confirmed")
          .waitFor();
        await mapStreetDialog.getByRole("button", { name: "Refresh preview" }).click();
        await mapStreetDialog.getByText("Salesperson A", { exact: true }).click();
        await mapStreetDialog
          .getByRole("button", { name: "Assign 11 households", exact: true })
          .click();
        await mapStreetDialog.waitFor({ state: "hidden" });
        assert(await mapStreet.evaluate((el) => el === document.activeElement));
        assert.equal((await page.evaluate(() => window.qaStreetRequest)).objectId, 1);
        await page.evaluate(() => {
          window.qaPreviewAttempt = false;
          window.qaPreviewSignal = undefined;
        });
        await mapStreet.click();
        await loading.waitFor();
        await page.waitForFunction(() => Boolean(window.qaPreviewSignal));
        await mapStreetDialog.getByRole("button", { name: "Close", exact: true }).click();
        await mapStreetDialog.waitFor({ state: "hidden" });
        assert(await page.evaluate(() => window.qaPreviewSignal.aborted));
        assert(await mapStreet.evaluate((el) => el === document.activeElement));
        await page.getByRole("button", { name: "Assign street", exact: true }).click();
        const street = page.getByRole("dialog", { name: "Assign street households" });
        await street.getByText("Salesperson A", { exact: true }).click();
        await street.getByText("Salesperson B", { exact: true }).click();
        assert(await street.getByText("6 households", { exact: true }).isVisible());
        assert(await street.getByText("5 households", { exact: true }).isVisible());
        const streetOverflow = await street.evaluate((el) => el.scrollWidth > el.clientWidth + 1);
        assert(!streetOverflow, "Street assignment overflow");
        await street.getByRole("button", { name: "Assign 11 households", exact: true }).click();
        await street.waitFor({ state: "hidden" });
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
  for (const width of newLeadOnly || process.env.CRM_QA_INQUIRIES_ONLY ? [] : [320, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("https://crm-preview.test/?mode=explorer");
    const map = page.getByTestId("explorer-map");
    await map.waitFor();
    assert.equal(
      await page.getByRole("complementary", { name: "Property details and results" }).isVisible(),
      false,
    );
    const search = page.getByRole("search", { name: "Find a property" });
    const filters = page.getByRole("button", { name: "Filters", exact: true });
    const [searchBox, filtersBox, mapBox] = await Promise.all([
      search.boundingBox(),
      filters.boundingBox(),
      map.boundingBox(),
    ]);
    assert(searchBox && filtersBox && mapBox);
    assert(searchBox.y + searchBox.height <= mapBox.y);
    assert(filtersBox.y + filtersBox.height <= mapBox.y);
    assert.equal(Math.abs(searchBox.y - filtersBox.y) < 2, width >= 1280);
    await page.waitForFunction(() =>
      document
        .querySelector('[data-testid="explorer-map"]')
        ?.getAttribute("data-visible")
        ?.includes("Gas Test Street"),
    );
    await page.evaluate(() => window.qaPanExplorer());
    const searchArea = page.getByRole("button", { name: "Search this area" });
    await searchArea.waitFor();
    const areaButtonBox = await searchArea.boundingBox();
    const pannedMapBox = await map.boundingBox();
    assert(
      areaButtonBox && pannedMapBox && areaButtonBox.y + areaButtonBox.height <= pannedMapBox.y,
    );
    await searchArea.click();
    await searchArea.waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "Results", exact: true }).click();
    await search.getByRole("button", { name: "Search by parcel ID" }).press("Enter");
    await page.waitForFunction(
      () => document.activeElement?.getAttribute("placeholder") === "Parcel ID and town",
    );
    await search.getByRole("button", { name: "Search by address or street" }).press("Enter");
    await page.waitForFunction(() => document.activeElement?.getAttribute("role") === "combobox");
    const resultsToggle = page.getByRole("button", { name: "Results", exact: true });
    await resultsToggle.press("Enter");
    const panel = page.getByRole("complementary", { name: "Property details and results" });
    const openFuels = () =>
      page.getByRole("dialog", { name: "Property filters" }).locator("summary").click();
    const closeFilters = async () => {
      await page.getByRole("button",{name:"Close filters",exact:true}).click();
      await page.getByRole("dialog",{name:"Property filters"}).waitFor({state:"detached"});
    };
    await page.waitForFunction(() => document.activeElement?.tagName === "H2");
    await panel.getByRole("button", { name: /Gas Test Street/ }).waitFor();
    await page.getByRole("button", { name: "Filters", exact: true }).click();
    await openFuels();
    await page.getByRole("checkbox", { name: "Gas", exact: true }).check();
    await page.keyboard.press("Escape");
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="explorer-map"]')?.getAttribute("data-visible") ===
        "Gas Test Street",
    );
    assert.equal(await panel.getByRole("button", { name: /Oil Test Street/ }).count(), 0);
    assert.equal(JSON.parse(await map.getAttribute("data-colors"))["footprint-0"], "#1763aa");
    await page.waitForFunction(() =>
      document
        .querySelector('[data-testid="explorer-map"]')
        ?.getAttribute("data-filter-bounds")
        ?.startsWith("[-71.35,"),
    );
    const gasBounds = await map.getAttribute("data-filter-bounds");
    const legend = page.locator("summary").filter({ hasText: "Map legend" });
    await legend.click();
    await page.getByLabel("Map colors").selectOption("property");
    await legend.click();
    assert.deepEqual(JSON.parse(await map.getAttribute("data-colors")), {});
    assert.equal(await map.getAttribute("data-visible"), "Gas Test Street");
    assert.equal(await map.getAttribute("data-filter-bounds"), gasBounds);
    await page.getByRole("button", { name: "Filters (1)" }).click();
    await openFuels();
    await page.getByRole("checkbox", { name: "Gas", exact: true }).uncheck();
    await page.getByRole("checkbox", { name: "Unknown", exact: true }).check();
    await page.keyboard.press("Escape");
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="explorer-map"]')?.getAttribute("data-visible") ===
        "Unknown Test Street",
    );
    await page.waitForFunction(
      (previous) =>
        document
          .querySelector('[data-testid="explorer-map"]')
          ?.getAttribute("data-filter-bounds") !== previous,
      gasBounds,
    );
    const unknownBounds = await map.getAttribute("data-filter-bounds");
    await page.getByRole("button", { name: "Filters (1)" }).click();
    await page.getByLabel("Property type", { exact: true }).selectOption("commercial");
    await closeFilters();
    await page.getByText("No matching parcels in the loaded area.", { exact: true }).waitFor();
    assert.equal(await map.getAttribute("data-filter-bounds"), unknownBounds);
    await page.getByRole("button", { name: "Filters (2)" }).click();
    await page.getByLabel("Property type", { exact: true }).selectOption("all");
    await closeFilters();
    await panel.getByRole("button", { name: /Unknown Test Street/ }).click();
    await panel.getByRole("heading", { name: "Unknown Test Street", exact: true }).waitFor();
    await panel.getByRole("button", { name: "Back to results" }).click();
    await panel.getByRole("button", { name: /Unknown Test Street/ }).waitFor();
    await page.waitForFunction(() => document.activeElement?.hasAttribute("data-parcel-result"));
    await page.keyboard.press("Escape");
    await panel.waitFor({ state: "hidden" });
    assert(await resultsToggle.evaluate((button) => button === document.activeElement));
    const savedToggle = page.getByRole("button", { name: /^Saved/ });
    await savedToggle.press("Enter");
    await panel.getByRole("heading", { name: /Saved properties/ }).waitFor();
    await panel.getByRole("button", { name: "Hide results panel" }).click();
    assert(await savedToggle.evaluate((button) => button === document.activeElement));
    await resultsToggle.click();
    await page.getByRole("button", { name: "Filters (1)" }).click();
    await openFuels();
    await page.getByRole("checkbox", { name: "Unknown", exact: true }).uncheck();
    await page.getByLabel("Property type", { exact: true }).selectOption("commercial");
    await closeFilters();
    await page.waitForFunction(() => {
      const parcelMap = document.querySelector('[data-testid="explorer-map"]');
      const bounds = JSON.parse(parcelMap?.getAttribute("data-filter-bounds") ?? "null");
      return (
        parcelMap?.getAttribute("data-visible") === "Oil Test Street" &&
        bounds &&
        Math.abs(bounds[0] + 71.348) < 0.000001
      );
    });
    await page.getByRole("button", { name: "Filters (1)" }).click();
    await page.getByRole("button", { name: "Reset filters" }).click();
    await closeFilters();
    await search.getByRole("combobox").fill("QA Street, Chelmsford");
    await search.getByRole("button", { name: "Search", exact: true }).click();
    await page
      .getByText("QA Street, Chelmsford", { exact: false })
      .filter({ hasText: "Search area" })
      .waitFor();
    await page.getByRole("button", { name: "Filters", exact: true }).click();
    await page.getByLabel("Sales owner", { exact: true }).selectOption({ label: "Salesperson A" });
    await page.getByLabel("CRM stage", { exact: true }).selectOption("prelead");
    await page.waitForFunction(() => {
      const parcelMap = document.querySelector('[data-testid="explorer-map"]');
      return (
        parcelMap?.getAttribute("data-visible") === "Gas Test Street|Remote Test Property" &&
        JSON.parse(parcelMap.getAttribute("data-filter-bounds") ?? "null")?.[0] < -72
      );
    });
    await closeFilters();
    await panel.getByRole("link", { name: "Unmapped assignment" }).waitFor();
    const review = page.getByRole("navigation", { name: "Assigned household navigation" });
    const reviewBox = await review.boundingBox();
    const visibleMapBox = await map.boundingBox();
    assert(
      reviewBox &&
        visibleMapBox &&
        reviewBox.y > visibleMapBox.y + visibleMapBox.height / 3 &&
        reviewBox.y + reviewBox.height <= visibleMapBox.y + visibleMapBox.height,
    );
    assert.equal(
      await review.evaluate((el) => getComputedStyle(el.parentElement).backgroundColor),
      "rgba(0, 0, 0, 0)",
    );
    assert.equal(
      await panel.getByRole("navigation", { name: "Assigned household navigation" }).count(),
      0,
    );
    await review.getByRole("button", { name: "Start review", exact: true }).click();
    await review.getByText("Follow-up due", { exact: true }).waitFor();
    assert.equal(await review.getByRole("button", { name: "Previous" }).isDisabled(), true);
    assert.equal(await map.getAttribute("data-focus-key"), "qa-remote");
    await review.getByRole("button", { name: "Next household" }).click();
    assert.equal(await map.getAttribute("data-focus-key"), "qa-0");
    await review.getByRole("button", { name: "Next household" }).click();
    await panel.getByRole("heading", { name: "Unmapped assignment" }).waitFor();
    assert.equal(await review.getByRole("button", { name: "Next household" }).isDisabled(), true);
    await review.getByRole("button", { name: "Previous" }).click();
    await panel.getByRole("heading", { name: "Gas Test Street" }).waitFor();
    assert.equal(await page.evaluate(() => window.qaAssignmentRequest.stage), "prelead");
    await page.getByRole("button", { name: "Return to street search" }).click();
    await panel.getByRole("heading", { name: "Search results" }).waitFor();
    await page.getByRole("button", { name: "Clear search" }).click();
    await page.getByRole("button", { name: "Filters (1)" }).click();
    await page.getByLabel("Sales owner", { exact: true }).selectOption("all");
    await page.getByLabel("CRM stage", { exact: true }).selectOption("lead");
    await closeFilters();
    await page.waitForFunction(() => {
      const parcelMap = document.querySelector('[data-testid="explorer-map"]');
      const bounds = JSON.parse(parcelMap?.getAttribute("data-filter-bounds") ?? "null");
      return (
        parcelMap?.getAttribute("data-visible") === "Oil Test Street" &&
        bounds &&
        Math.abs(bounds[0] + 71.348) < 0.000001
      );
    });
    await page.getByRole("button", { name: "Filters (1)" }).click();
    await page.getByLabel("Sales owner", { exact: true }).selectOption("unassigned");
    await page.getByLabel("CRM stage", { exact: true }).selectOption("all");
    await closeFilters();
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="explorer-map"]')?.getAttribute("data-visible") ===
        "Unknown Test Street",
    );
    assert(
      await page
        .locator("#workspace-content")
        .evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
    );
    console.log(
      "PASS Property Explorer",
      width,
      "docked toolbar, keyboard focus, independent fuel colors, filtering and property details",
    );
  }
  if (!newLeadOnly && !process.env.CRM_QA_INQUIRIES_ONLY) {
    await page.goto("https://crm-preview.test/?mode=explorer-sales");
    const map = page.getByTestId("explorer-map");
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="explorer-map"]')?.getAttribute("data-visible") ===
        "Gas Test Street|Remote Test Property",
    );
    assert.equal(await page.evaluate(() => window.qaAssignmentRequest.owner), "mine");
    const review = page.getByRole("navigation", { name: "Assigned household navigation" });
    const panel = page.getByRole("complementary", { name: "Property details and results" });
    assert.equal(await panel.isVisible(), false);
    await review.getByRole("button", { name: "Start review" }).click();
    await panel.getByRole("heading", { name: "Remote Test Property" }).waitFor();
    await review.getByRole("button", { name: "Next household" }).click();
    await panel.getByRole("heading", { name: "Gas Test Street" }).waitFor();
    await page.getByRole("button", { name: "Filters", exact: true }).click();
    await page.getByText("Showing your assignments", { exact: true }).waitFor();
    assert.equal(await page.getByLabel("Sales owner", { exact: true }).count(), 0);
    await page.getByLabel("CRM stage", { exact: true }).selectOption("lead");
    await page
      .getByText("No matching assignments with a confirmed map location.", { exact: true })
      .waitFor();
    assert.equal(await map.getAttribute("data-visible"), "");
    console.log("PASS Sales Explorer scope and lead-stage filter");
  }
  for (const width of newLeadOnly || process.env.CRM_QA_EXPLORER_ONLY ? [] : [390, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("https://crm-preview.test/?mode=inquiries");
    const workspace = page.getByRole("main");
    const last = workspace.getByRole("link", { name: "Inquiry 25", exact: true });
    await last.waitFor();
    await workspace.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    const lastBox = await last.boundingBox();
    assert(lastBox && lastBox.y >= 0 && lastBox.y + lastBox.height <= 800);
    const footer = await workspace.getByRole("button", { name: "Next" }).boundingBox();
    assert(footer && footer.y + footer.height <= 800);
    const scroll = await workspace.evaluate((element) => ({
      documentHeight: document.scrollingElement.scrollHeight,
      viewport: window.innerHeight,
      documentTop: window.scrollY,
      workspaceTop: element.scrollTop,
    }));
    assert.equal(scroll.documentHeight, scroll.viewport, JSON.stringify(scroll));
    assert.equal(scroll.documentTop, 0);
    assert(scroll.workspaceTop > 0);
    await workspace.getByRole("checkbox", { name: "Select this page" }).check();
    await workspace.getByText("25 selected", { exact: true }).waitFor();
    await workspace.getByRole("button", { name: "Clear selection" }).click();
    for (const index of [1, 2])
      await workspace
        .getByRole("checkbox", { name: `Select inquiry from Inquiry ${index}`, exact: true })
        .check();
    await workspace.getByRole("button", { name: "Delete selected" }).click();
    const confirmation = page.getByRole("alertdialog");
    await confirmation.getByRole("heading", { name: "Delete 2 selected inquiries?" }).waitFor();
    await confirmation.getByRole("button", { name: "Cancel" }).click();
    assert.equal(await page.evaluate(() => window.qaDeletedInquiries), undefined);
    await workspace.getByRole("button", { name: "Delete selected" }).click();
    await confirmation.getByRole("button", { name: "Delete inquiries" }).click();
    await workspace
      .getByRole("link", { name: "Inquiry 1", exact: true })
      .waitFor({ state: "hidden" });
    await workspace.getByRole("button", { name: "Deleted inquiries", exact: true }).click();
    await workspace.getByRole("checkbox", { name: "Select this page" }).check();
    await workspace.getByRole("button", { name: "Restore" }).click();
    await confirmation.getByRole("button", { name: "Confirm" }).click();
    await workspace.getByText("No deleted inquiries.", { exact: true }).waitFor();
    await workspace.getByRole("button", { name: "Back to incoming inquiries" }).click();
    await workspace.getByRole("link", { name: "Inquiry 1", exact: true }).waitFor();
    console.log(
      "PASS Incoming inquiries",
      width,
      "scroll boundary, pagination, bulk delete and restore",
    );
  }
  if (!process.env.CRM_QA_EXPLORER_ONLY && !process.env.CRM_QA_INQUIRIES_ONLY) {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto("https://crm-preview.test/?mode=new-lead");
    await page.getByRole("button", { name: "New lead" }).click();
    const dialog = page.getByRole("dialog");
    assert.equal(await dialog.getByText("Service", { exact: true }).count(), 0);
    await dialog.getByLabel("Name", { exact: true }).fill("Sales lead");
    const submit = dialog.getByRole("button", { name: "Create lead" });
    await submit.click();
    await dialog
      .getByText("Provide at least an email or a phone number", { exact: true })
      .waitFor();
    await dialog.getByLabel("Email", { exact: true }).fill("lead@example.test");
    await submit.click();
    await dialog
      .getByRole("alert")
      .getByText("Your workspace access does not allow you to create this lead.")
      .waitFor();
    assert.equal(
      await dialog.getByLabel("Email", { exact: true }).inputValue(),
      "lead@example.test",
    );
    await submit.click();
    await dialog.waitFor({ state: "hidden" });
    const created = await page.evaluate(() => window.qaCreatedLead);
    assert.equal(created.email, "lead@example.test");
    assert.equal(Object.hasOwn(created, "service_type"), false);
    console.log("PASS New lead form: no Service field, inline errors, and successful retry");
  }
  assert.deepEqual(errors, []);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("https://crm-preview.test/?mode=records");
  await page.getByRole("heading", { name: "Households and property estimates" }).waitFor();
  await page.screenshot({ path: resolve(root, "mobile-records.png") });
  console.log(
    "Synthetic component viewport checks passed; live authentication, GIS and device keyboards require separate acceptance checks.",
  );
  }
} finally {
  await browser?.close();

}
