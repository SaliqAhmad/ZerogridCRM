// Local component QA with synthetic data. No Supabase requests or CRM writes.
// Install the optional test runtime: npm install --prefix tmp/mobile-qa --no-save playwright-core
import { createServer } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { chromium } from "../tmp/mobile-qa/node_modules/playwright-core/index.mjs";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve, basename } from "node:path";
import assert from "node:assert/strict";
const root = resolve("tmp/mobile-qa-generated");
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
const explorerParcels = ["Gas", "Oil", "Unknown", "Shop"].map((label, index) => ({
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
    address: index === 3 ? "20 Test Street" : label + " Test Street",
    town: "Chelmsford",
    townId: 56,
    street: "Test Street",
    category: index === 3 ? "commercial" : "residential",
    useDescription: index === 3 ? "Commercial" : "Single family",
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
  recentHouseholdOutreach: [
    {
      id: "qa-event",
      actor: "QA Rep",
      time: "2026-12-10T14:00:00Z",
      status: "contacted",
      previous: "not_contacted",
      note: "Discussed next visit",
    },
  ],
  listSalesHouseholds: { rows: [], total: 0 },
  getParcelOwners: {},
  getAssignmentGeometry: { parcels: [], unavailable: false },
  getParcelListSummary: { ownersByKey: {}, savedKeys: [], statusesByKey: {}, propertyOwners: {} },
  getFieldSummary: {
    offline: true,
    attempted: [],
    blocked: [],
    visited: [],
    knocks: 0,
    conversations: 0,
    missed: 0,
    interested: 0,
    followups: 0,
  },
  listTerritories: { unavailable: false, territories: [], doors: [], complete: true, missing: 0 },
  listSalesLocations: {
    unavailable: false,
    locations: [{ userId: "qa-sales", name: "QA Rep", point: [-71.344, 42.6], simulated: false }],
  },
  listTrackedSalesHomes: {
    homes: [
      {
        id: "gas",
        address: "Gas Test Street",
        name: "Local assignment",
        outreach_status: "contacted",
      },
    ],
    total: 1,
  },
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
  listTownParcelFuels: {
    unavailable: false,
    rows: [
      { parcel_key: "qa-0", fuel: "gas", checked_at: "2026-11-16" },
      { parcel_key: "qa-1", fuel: "oil", checked_at: "2026-11-16" },
    ],
  },
  listPropertyProspects: { unavailable: false, prospects: [], total: 0 },
  getPropertyProspect: { prospect: null },
  getSavedAssessmentParcel: null,
  getParcelMunicipalities: [
    {
      type: "Feature",
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [-71.36, 42.59],
            [-71.34, 42.59],
            [-71.34, 42.61],
            [-71.36, 42.61],
            [-71.36, 42.59],
          ],
        ],
      },
      properties: { id: 160, name: "Lowell" },
    },
    {
      type: "Feature",
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [-71.36, 42.59],
            [-71.34, 42.59],
            [-71.34, 42.61],
            [-71.36, 42.61],
            [-71.36, 42.59],
          ],
        ],
      },
      properties: { id: 56, name: "Chelmsford" },
    },
  ],
  getParcelAssessorRecord: { status: "unmatched" },
  checkParcelFuels: { rows: [], unavailableCount: 1 },
  getTownHouseholdStatuses: { points: [], statuses: {} },
  getTownMapMatches: { points: [], count: 0, complete: true },
  listMembers: ["A", "B"].map((name) => ({
    id: name,
    user_id: name,
    role: "sales",
    base_role: "sales",
    role_name: "Sales",
    status: "active",
    joined_at: "2026-11-01",
    full_name: "Salesperson " + name,
    email: name + "@example.invalid",
    permissions: ["leads.edit"],
  })),
  listAssignableMembers: ["A", "B"].map((name) => ({
    id: name,
    user_id: name,
    role: "sales",
    base_role: "sales",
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
  resolveId(id, importer) {
    if (id === "./mapbox-property-map") return "\0qa-map";
    if (id.endsWith(".functions")) return "\0qa-functions:" + id;
    if (id === "@tanstack/react-start") return "\0qa-start";
    if (id === "@tanstack/react-router") return "\0qa-router";
    if (/(?:^|\/)integrations\/supabase\/client(?:\.ts)?$/.test(id.replaceAll("\\", "/")))
      return "\0qa-supabase";
  },
  load(id) {
    if (id === "\0qa-map")
      return `import React,{useEffect} from 'react'; export default function MapFixture(props){useEffect(()=>{props.onViewport([-71.36,42.59,-71.34,42.61],16);window.qaPanExplorer=()=>props.onViewport([-71.35,42.59,-71.33,42.61],16)},[props.onViewport,props.focusRequest]); return React.createElement('div',{'data-testid':'explorer-map','data-route':props.fieldRoute?.coordinates.length,'data-visible':props.collection.features.map(f=>f.properties.address).join('|'),'data-colors':JSON.stringify(props.parcelColors||{}),'data-filter-bounds':JSON.stringify(props.filterBounds),'data-focus-key':props.focus?.properties.key,style:{height:'100%'}});}`;
    if (id === "\0qa-start") return "export const useServerFn = fn => fn;";
    if (id === "\0qa-router")
      return `import React from 'react'; export const Link=({to,search,params,state,preload,...props})=>React.createElement('a',{...props,href:to+(search?'?'+new URLSearchParams(search):'')});export const createFileRoute=()=>options=>({...options,useSearch:()=>({view:new URLSearchParams(location.search).get('view')??(location.search.includes('mode=inquiries')?'inquiries':undefined)})});export const useNavigate=()=>()=>{};export const useRouter=()=>({});export const useLocation=()=>({state:{}});export const useRouterState=({select})=>select({location:{pathname:'/leads'}});`;
    if (id === "\0qa-supabase")
      return `const channel={on(){return this},subscribe(){return this}};export const supabase={channel:()=>channel,removeChannel(){},auth:{signOut:async()=>{},refreshSession:async()=>{window.refreshCount=(window.refreshCount??0)+1;return {data:{session:{}},error:null}}},storage:{from:()=>({getPublicUrl:()=>({data:{publicUrl:''}})})}};`;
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
              return `export const ${n}=async({data,signal})=>{ window.qaStreetRequest=data; if(data.objectId && !window.qaPreviewReady) { window.qaPreviewSignal=signal; await new Promise((_,reject)=>{window.qaTimeoutPreview=()=>reject(new Error('The operation was aborted due to timeout')); signal.addEventListener('abort',()=>reject(signal.reason),{once:true});}); } return values.previewStreetAssignment; };`;
            if (n === "assignStreetHouseholds")
              return `export const ${n}=async({data})=>{ window.qaStreetRequest=data; if(data.objectId && !window.qaSaveAttempt) { window.qaSaveAttempt=true; await new Promise((_,reject)=>{window.qaRejectSave=()=>reject(new Error('Street assignment was not saved'));}); } return values.assignStreetHouseholds; };`;
            if (n === "assignSalesHouseholds")
              return "export const assignSalesHouseholds=async({data})=>{ window.qaAssignment=data; return {ok:true}; };";
            if (n === "getPropertyAssignments")
              return "export const getPropertyAssignments=async()=>window.qaAssignment ? [{id:'qa-household',property_unit:'single',is_prelead:true,status:'new',assigned_to:window.qaAssignment.owners[0],owner:{name:'Salesperson '+window.qaAssignment.owners[0],avatarPath:null}}] : [];";
            if (n === "getPropertyCardTowns")
              return 'export const getPropertyCardTowns=async()=>[{id:56,name:"Chelmsford"}];';
            if (n === "getPropertyCards")
              return `export const getPropertyCards=async({data})=>{
                (window.qaCatalog??=[]).push(data);
                const features=values.queryParcels.collection.features;
                return {cards:features.slice(data.offset?1:0,data.offset?2:1).map(({properties})=>({properties,snapshot:{version:"a".repeat(64),chunk:0}})),next:data.offset?null:24};
              };`;
            if (n === "getPropertyCardParcel")
              return "export const getPropertyCardParcel=async({data})=>values.queryParcels.collection.features.find(p=>p.properties.objectId===data.objectId);";
            if (n === "getHouseholdPropertyDetails")
              return 'export const getHouseholdPropertyDetails=async()=>({lead:{name:"Sample contact",is_prelead:true,status:"new"},parcel:values.queryParcels.collection.features[0]});';
            if (n === "listSalesHouseholds")
              return `export const listSalesHouseholds=async({data})=>{
                (window.qaHouseholdReads??=[]).push(data.search);
                if(!data.search) return values.listSalesHouseholds;
                return {total:1,rows:[{id:"test-household",name:"Sample contact",address:"24 Main St",property_key:"qa-24",is_prelead:true,status:"new",outreach_status:"not_contacted",owner:{name:"Unassigned"},created_at:"2026-12-01T17:00:00Z"}]};
              };`;
            if (n === "getParcelOwners" || n === "getParcelMunicipalities")
              return `export const ${n}=async()=>{(window.qaParcelReads??=[]).push("${n}");return values.${n}};`;
            if (n === "listLeads")
              return "export const listLeads=async()=>{ const removed=window.qaDeletedInquiries??[]; return {total:values.listLeads.total-removed.length,leads:values.listLeads.leads.filter(row=>!removed.includes(row.id))}; };";
            if (n === "listArchivedLeads")
              return "export const listArchivedLeads=async()=>{ const rows=values.listLeads.leads.filter(row=>window.qaDeletedInquiries?.includes(row.id)); return {rows,total:rows.length}; };";
            if (n === "bulkCrmAction")
              return "export const bulkCrmAction=async({data})=>{ const ids=data.targets.map(({id})=>id); window.qaDeletedInquiries=data.action==='archive'?ids:(window.qaDeletedInquiries??[]).filter(id=>!ids.includes(id)); return {count:ids.length}; };";
            if (n === "syncDoorVisit")
              return "export const syncDoorVisit=async({data})=>{window.qaVisit=data;return 'saved';};";
            if (n === "shareSalesLocation")
              return "export const shareSalesLocation=async({data})=>{if(window.qaSharingFails)throw new Error('offline');window.qaShared=data;return {unavailable:false};};";
            if (n === "getSessionSummary")
              return "export const getSessionSummary=async()=>{ const fault=await window.sessionFault?.(); if(fault)return fault; const session=values.getSessionSummary; if(location.search.includes('superAdmin=true')) return {...session,memberships:session.memberships.map(m=>({...m,custom_role:'super_admin'}))}; return /mode=(new-lead|explorer-sales|preleads-sales)/.test(location.search)?{...session,userId:'33333333-3333-4333-8333-333333333333',memberships:session.memberships.map(m=>({...m,role:'sales'}))}:session; };";
            if (n === "filterMapPropertyAssignments")
              return "export const filterMapPropertyAssignments=async({data})=>{ window.qaCrmFilter=data;const assignments={'qa-0':['A','prelead'],'qa-1':['B','lead']};const owner=data.owner==='mine'?'A':data.owner;return {keys:data.keys.filter(k=>{const row=assignments[k];return row?(owner==='all'||owner===row[0])&&(data.stage==='all'||data.stage===row[1]):owner==='unassigned'&&data.stage==='all';})}; };";
            if (n === "getSalesPerformance")
              return "export const getSalesPerformance=async()=>({rows:[],total:0,canViewTeam:true,trainingUnavailable:false})";
            if (n === "listAssignedMapProperties")
              return "export const listAssignedMapProperties=async({data})=>{window.qaAssignmentRequest=data;const gas=values.queryParcels.collection.features[0];const remote={...gas,properties:{...gas.properties,key:'qa-remote',footprint:'remote',objectId:44,address:'Remote Test Property'},geometry:{...gas.geometry,coordinates:gas.geometry.coordinates.map(r=>r.map(([x,y])=>[x-1,y]))}};return data.stage==='lead'?{parcels:[],records:[],geometryUnavailable:false}:{parcels:[gas,remote],records:[{id:'remote',name:'Remote assignment',address:'Remote Test Property',directKey:'qa-remote',outcome:'not_contacted',isPrelead:true,followupDue:true,parcelKeys:['qa-remote']},{id:'gas',name:'Local assignment',address:'Gas Test Street',directKey:'qa-0',observedUpdate:window.qaObservedUpdate??=new Date(Date.now()+60000).toISOString(),outcome:'contacted',isPrelead:true,followupDue:false,parcelKeys:['qa-0']},{id:'unmapped',name:'Unmapped assignment',isPrelead:true,followupDue:false,parcelKeys:[]}],geometryUnavailable:false};};";
            if (n === "getNearbyParcels")
              return "import {packViewport} from '@/lib/parcel-viewport';export const getNearbyParcels=async()=>{window.qaNearbyReads=(window.qaNearbyReads||0)+1;if(location.search.includes('hold=true')) await new Promise(resolve=>(window.pendingAreas??=[]).push(resolve));return packViewport(values.queryParcels)};";
            if (n === "queryParcels")
              return "export const queryParcels=async({data})=>data.query.mode==='search'?{...values.queryParcels,scope:{kind:'street',label:'QA Street, Chelmsford',footprints:values.queryParcels.collection.features.map(f=>f.properties.footprint)}}:values.queryParcels;";
            if (n === "getExactPropertyParcel")
              return "export const getExactPropertyParcel=async({data})=>values.queryParcels.collection.features.find(({properties})=>properties.address===data.text)??null;";
            if (n === "createLead")
              return "export const createLead=async({data})=>{ if(!window.qaLeadAttempt){ window.qaLeadAttempt=true; throw new Error('Your workspace access does not allow you to create this lead.'); } window.qaCreatedLead=data.lead; return {id:'qa-new-lead'}; };";
            return `export const ${n}=async()=>Object.hasOwn(values,${JSON.stringify(n)})?values[${JSON.stringify(n)}]:{};`;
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
import {SalesMapGate} from '@/components/app/sales-location';
import {AssignExplorerHousehold} from '@/components/app/household-sales';
import {AssignStreet} from '@/components/app/assign-street';
import {IncomeQualification} from '@/components/app/income-qualification';
import {ChatWorkspace} from '@/components/app/chat';
import {DashboardOverviewMetrics} from '@/components/app/dashboard-overview-metrics';
import {Route as InboxRoute} from '@/routes/_authenticated/inbox';
import {NewLeadDialog} from '@/components/app/leads-ui';
const mode=new URLSearchParams(location.search).get('mode');
function ContextProbe(){useWorkspace();window.__crmContextRenders=(window.__crmContextRenders||0)+1;return null;}
function PropertyActions(){const [basket,setBasket]=React.useState([]);return <AssignExplorerHousehold property={{key:"qa-parcel",objectId:1,address:"10 Pilot Street",street:"PILOT ST",town:"CHELMSFORD",townId:56,footprint:"qa-footprint",category:"residential",units:1,useDescription:"Single Family"}} basket={basket} setBasket={setBasket}/>;}
const client=new QueryClient();
window.refreshSessionSummary=()=>client.refetchQueries({queryKey:["session-summary"]});
function App(){return <QueryClientProvider client={client}><WorkspaceShell><ContextProbe/>{mode==='new-lead'?<NewLeadDialog orgId="qa-org"/>:(mode==='inquiries'||mode?.startsWith('preleads'))?<InboxRoute.component/>:mode?.startsWith('explorer')?<div className="flex flex-col" style={{height:"calc(100dvh - 80px)"}}><SalesMapGate><PropertyExplorer/></SalesMapGate></div>:mode==='chat'?<ChatWorkspace orgId="qa-org" userId="qa-user" initialRoom="qa-general-room"/>:<>
<PageHeader title="Households and property estimates" description="Synthetic mobile layout checks" action={<><Button>Assign household</Button><Button variant="outline">Archive selected</Button></>}/>
<div className="space-y-4 p-4 md:p-8">
{mode==='dashboard'?<DashboardOverviewMetrics totals={{pipelineValue:12345678,wonValue:3456,leads:123,open:120,won:2,lost:1,newLast30:22,winRate:67,avgDealValue:1728}}/>:<>
<Table mobileLayout="cards"><TableHeader><TableRow><TableHead><input type="checkbox" aria-label="Select all"/></TableHead>{['Name','Contact','Status','Stage','Owner','Actions'].map(x=><TableHead key={x}>{x}</TableHead>)}</TableRow></TableHeader><TableBody>{[1,2].map(n=><TableRow key={n}><TableCell><input type="checkbox" aria-label={'Select '+n}/></TableCell><TableCell><a href="#detail">A household with a long name and a long address</a></TableCell><TableCell>averylongemailaddresswithoutspaces@example.invalid</TableCell><TableCell>Qualified</TableCell><TableCell>Send Signed Proposal and Disclosure to HPC</TableCell><TableCell>Salesperson Name</TableCell><TableCell><Button size="sm">Open household</Button></TableCell></TableRow>)}</TableBody></Table>
<PropertyEstimateSummary property={{residentialArea:2426,yearBuilt:1942,useDescription:"Single Family Residential"}} assessor={{status:"found",record:{sections:[{title:"Building 1",headers:[],rows:[["Total Rooms","8"],["Bedrooms","3"]]}]}}}/>
<PropertyActions/>
<section aria-label="Parcel street fixture"><AssignStreet objectId={1} expectedFootprint="qa-footprint"/></section>
<section aria-label="Street search fixture"><AssignStreet town="Chelmsford" street="Pilot Street"/></section>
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
  define: { "import.meta.env.VITE_MAPBOX_PUBLIC_TOKEN": JSON.stringify("pk.fixture") },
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
  const styles = [];
  await page.route("https://api.mapbox.com/styles/v1/mapbox/**", (route) => {
    styles.push(new URL(route.request().url()).pathname.split("/").pop());
    return route.fulfill({
      json: {
        version: 8,
        sources: {},
        layers: [{ id: "base", type: "background", paint: { "background-color": "#555555" } }],
      },
      headers: { "access-control-allow-origin": "*" },
    });
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(10000);
  // Use real browser IndexedDB across a navigation. No live household information.
  writeFileSync(
    resolve(root, "parcel-cache.html"),
    `<script type="module">
    import {createParcelCache} from "@/components/app/property-explorer/parcel-cache";
    import {parcelStorage} from "@/components/app/property-explorer/parcel-storage";
    import {packViewport} from "@/lib/parcel-viewport";
    import {normalizeParcelResponse} from "@/lib/parcels";
    const scope={orgId:"fixture",userId:"user",townId:160};
    const bounds=[-71.31,42.63,-71.306,42.632];
    const features=[1,2].map(id=>({type:"Feature",properties:{
      OBJECTID:id,PROP_ID:String(id),LOC_ID:"parcel",TOWN_ID:160,USE_CODE:"101",OWNER1:"Private name",OWN_ADDR:"Private address"
    },geometry:{type:"Polygon",coordinates:[[[-71.309,42.631],[-71.307,42.631],[-71.307,42.6305],[-71.309,42.631]]]}}));
    let saved=Promise.resolve();
    const cache=createParcelCache({...parcelStorage,write:rows=>saved=parcelStorage.write(rows)});
    let calls=0,reused=0;
    const read=async({data})=>{
      calls++;
      reused=data.cached?.length??0;
      const snapshot=normalizeParcelResponse({type:"FeatureCollection",features:reused===2?[]:features});
      return packViewport({...snapshot,snapshotVersion:"f".repeat(64)});
    };
    window.checkCache=async()=>{
      const data=await cache.load(scope,bounds,read,new AbortController().signal);
      await saved;
      await cache.load(scope,bounds,read,new AbortController().signal);
      return {calls,reused,keys:data.collection.features.map(x=>x.properties.key),personal:JSON.stringify(data).includes("Private")};
    };
  </script>`,
  );
  await page.goto("http://127.0.0.1:5187/parcel-cache.html");
  const cold = await page.evaluate(() => window.checkCache());
  assert.equal(cold.calls, 1);
  assert.equal(cold.personal, true);
  await page.reload();
  const warm = await page.evaluate(() => window.checkCache());
  assert.equal(warm.calls, 1);
  assert.equal(warm.reused, 2);
  assert.deepEqual(warm.keys, cold.keys);
  assert.equal(warm.personal, false);
  console.log("PASS IndexedDB reload, version recheck, owner redaction and shared condo outlines");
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
        const summary = page.getByRole("region", { name: "Property at a glance" });
        await summary.getByText("2,426 sq ft", { exact: true }).waitFor();
        assert(await summary.getByText("Total rooms", { exact: true }).isVisible());
        const property = page.getByRole("region", { name: "CRM status and owner" });
        const assignProperty = property.getByRole("button", {
          name: "Assign owner",
          exact: true,
        });
        await assignProperty.focus();
        await page.keyboard.press("Enter");
        const assignment = page.getByRole("dialog", { name: "Assign household", exact: true });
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
        await property.getByRole("button", { name: "Owner, Salesperson B. View names" }).waitFor();
        await property.getByRole("button", { name: "Change owner", exact: true }).waitFor();
        assert.deepEqual(await page.evaluate(() => window.qaAssignment.owners), ["B"]);
        const mapStreet = page
          .getByRole("region", { name: "Parcel street fixture" })
          .getByRole("button", { name: "Assign street", exact: true });
        await mapStreet.focus();
        await page.keyboard.press("Enter");
        const mapStreetDialog = page.getByRole("dialog", { name: "Assign street households" });
        const loading = mapStreetDialog
          .getByRole("status")
          .filter({ hasText: "Loading street households" });
        await loading.waitFor();
        assert.equal(await loading.getAttribute("aria-atomic"), "true");
        await page.waitForFunction(() => Boolean(window.qaPreviewSignal));
        await mapStreetDialog.getByRole("button", { name: "Close", exact: true }).click();
        await mapStreetDialog.waitFor({ state: "hidden" });
        await page.waitForFunction(() => window.qaPreviewSignal.aborted);
        assert(await mapStreet.evaluate((el) => el === document.activeElement));
        await page.evaluate(() => {
          window.qaTimeoutPreview = undefined;
        });
        await mapStreet.click();
        await loading.waitFor();
        await page.waitForFunction(() => typeof window.qaTimeoutPreview === "function");
        await page.evaluate(() => window.qaTimeoutPreview());
        await mapStreetDialog
          .getByRole("alert")
          .getByText("The street data took too long to load", { exact: false })
          .waitFor();
        await page.evaluate(() => {
          window.qaPreviewReady = true;
        });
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
        await page
          .getByRole("region", { name: "Street search fixture" })
          .getByRole("button", { name: "Assign street", exact: true })
          .click();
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
        await dialog.evaluate((el) =>
          Promise.allSettled(el.getAnimations().map((animation) => animation.finished)),
        );
        const rect = await dialog.boundingBox();
        assert(
          rect.x >= 0 &&
            rect.x + rect.width <= width + 1 &&
            rect.y >= 0 &&
            rect.y + rect.height <= height + 1,
          "Dialog exceeds viewport " + JSON.stringify({ rect, width, height }),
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
    await page.emulateMedia({ reducedMotion: width === 768 ? "reduce" : "no-preference" });
    await page.goto("http://127.0.0.1:5187/?mode=explorer&hold=true");
    const ring = page.locator("[data-property-loading]:visible");
    await ring.waitFor({ timeout: 10000 });
    const checkCenter = async (open) => {
      const rect = await page.getByTestId("explorer-map").boundingBox();
      const indicator = await ring.boundingBox();
      assert(rect && indicator);
      if (open) {
        const sheet = await page
          .getByRole("complementary", {
            name: "Property details and results",
          })
          .boundingBox();
        assert(sheet);
        if (width >= 1024) rect.width = sheet.x - rect.x;
        else rect.height = sheet.y - rect.y;
      }
      const x = indicator.x + indicator.width / 2;
      const y = indicator.y + indicator.height / 2;
      assert(Math.abs(x - rect.x - rect.width / 2) < 2, "Horizontal center at " + width);
      assert(Math.abs(y - rect.y - rect.height / 2) < 2, "Vertical center at " + width);
      assert(
        await page.evaluate(
          ([x, y]) =>
            Boolean(document.elementFromPoint(x, y)?.closest('[data-testid="explorer-map"]')),
          [x, y],
        ),
      );
    };
    await checkCenter(false);
    const label = ring.getByText("Loading homes", { exact: true });
    assert.equal(await label.isVisible(), width >= 1024);
    const badge = await ring.boundingBox();
    assert(badge && badge.height <= 32 && (width >= 1024 || badge.width <= 32));
    const spinner = ring.locator("[data-property-loading-ring]");
    assert.equal(await spinner.count(), 1);
    const motion = await spinner.evaluate((el) => getComputedStyle(el).animationName);
    assert.equal(motion === "none", width === 768);
    await page.getByRole("button", { name: "Results", exact: true }).press("Enter");
    await page
      .getByRole("complementary", { name: "Property details and results" })
      .evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    await checkCenter(true);
    await page.evaluate(() => {
      history.replaceState(null, "", "?mode=explorer");
      window.pendingAreas.forEach((finish) => finish());
    });
    await ring.waitFor({ state: "hidden", timeout: 5000 });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("http://127.0.0.1:5187/?mode=explorer");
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
    assert(searchBox.y >= mapBox.y && searchBox.y + searchBox.height <= mapBox.y + mapBox.height);
    assert(
      filtersBox.y >= mapBox.y && filtersBox.y + filtersBox.height <= mapBox.y + mapBox.height,
    );
    assert(
      searchBox.x + searchBox.width <= filtersBox.x + 1 ||
        filtersBox.x + filtersBox.width <= searchBox.x + 1 ||
        searchBox.y + searchBox.height <= filtersBox.y + 1 ||
        filtersBox.y + filtersBox.height <= searchBox.y + 1,
      "Search and filter controls overlap",
    );
    await page.waitForFunction(() =>
      document
        .querySelector('[data-testid="explorer-map"]')
        ?.getAttribute("data-visible")
        ?.includes("Gas Test Street"),
    );
    assert(!(await map.getAttribute("data-visible")).includes("20 Test Street"));
    await page.evaluate(() => window.qaPanExplorer());
    const resultsToggle = page.getByRole("button", { name: "Results", exact: true });
    await resultsToggle.press("Enter");
    const panel = page.getByRole("complementary", { name: "Property details and results" });
    const openFuels = () => page.getByRole("dialog", { name: "Property filters" }).waitFor();
    const closeFilters = () =>
      page.getByRole("button", { name: "Close filters", exact: true }).click();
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
    const gasBounds = await map.getAttribute("data-filter-bounds");
    await panel.getByRole("button", { name: "Hide results panel" }).click();
    await panel.waitFor({ state: "hidden" });
    const legend = page.locator('summary[aria-label="Map legend"]');
    await legend.click();
    assert.equal(await page.getByLabel("Map colors").isDisabled(), true);
    assert.equal(await page.getByLabel("Map colors").inputValue(), "fuel");
    await legend.click();
    assert.equal(await map.getAttribute("data-visible"), "Gas Test Street");
    assert.equal(await map.getAttribute("data-filter-bounds"), gasBounds);
    await resultsToggle.click();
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
    await page.getByRole("button", { name: "Filters (1)" }).click();
    assert.equal(await page.getByLabel("Property type", { exact: true }).count(), 0);
    await closeFilters();
    await panel.getByRole("button", { name: /Unknown Test Street/ }).click();
    await panel.getByRole("heading", { name: "Unknown Test Street", exact: true }).waitFor();
    await panel.getByRole("button", { name: "Results", exact: true }).click();
    await panel.getByRole("button", { name: /Unknown Test Street/ }).waitFor();
    await page.waitForFunction(() => document.activeElement?.hasAttribute("data-parcel-result"));
    await panel.getByRole("button", { name: "Hide results panel" }).click();
    await panel.waitFor({ state: "hidden" });
    await resultsToggle.and(page.locator(":focus")).waitFor();
    const savedToggle = page.getByRole("button", { name: /^Saved/ });
    await savedToggle.press("Enter");
    await panel.getByRole("button", { name: /^Saved properties/, expanded: true }).waitFor();
    await panel.getByRole("button", { name: "Hide results panel" }).click();
    await savedToggle.and(page.locator(":focus")).waitFor();
    await resultsToggle.click();
    await page.getByRole("button", { name: "Filters (1)" }).click();
    await openFuels();
    await page.getByRole("checkbox", { name: "Unknown", exact: true }).uncheck();
    await page.getByRole("checkbox", { name: "Oil", exact: true }).check();
    await closeFilters();
    await page.waitForFunction(() => {
      const parcelMap = document.querySelector('[data-testid="explorer-map"]');
      return parcelMap?.getAttribute("data-visible") === "Oil Test Street";
    });
    await page.getByRole("button", { name: "Filters (1)" }).click();
    await page.getByRole("button", { name: "Reset", exact: true }).click();
    await closeFilters();
    if (width < 640) await search.getByRole("button", { name: "Search properties" }).click();
    await search.getByRole("combobox").fill("QA Street, Chelmsford");
    await search.getByRole("button", { name: "Search properties", exact: true }).click();
    await page.getByRole("toolbar", { name: "Street selection and assignment" }).waitFor();
    await resultsToggle.click();
    await panel.getByRole("heading", { name: "Search results" }).waitFor();
    await page.getByRole("button", { name: "Filters", exact: true }).click();
    await page.getByLabel("Sales owner", { exact: true }).selectOption({ label: "Salesperson A" });
    await page.getByLabel("CRM stage", { exact: true }).selectOption("prelead");
    await page.waitForFunction(() => {
      const parcelMap = document.querySelector('[data-testid="explorer-map"]');
      return parcelMap?.getAttribute("data-visible") === "Gas Test Street";
    });
    await closeFilters();
    if (width < 640) await search.getByRole("button", { name: "Search properties" }).click();
    await search.getByRole("combobox").fill("");
    await search.getByRole("combobox").press("Enter");
    await page.getByRole("button", { name: "Filters (2)" }).click();
    await page.getByLabel("Sales owner", { exact: true }).selectOption("all");
    await page.getByLabel("CRM stage", { exact: true }).selectOption("lead");
    await closeFilters();
    await page.waitForFunction(() => {
      const parcelMap = document.querySelector('[data-testid="explorer-map"]');
      return parcelMap?.getAttribute("data-visible") === "Oil Test Street";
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
    if (width < 640) await search.getByRole("button", { name: "Search properties" }).click();
    await search.getByRole("combobox").fill("20 Test Street");
    await search.getByRole("button", { name: "Search properties", exact: true }).click();
    await page
      .getByRole("alert")
      .filter({ hasText: "This address is classified as commercial." })
      .waitFor();
    await panel.waitFor({ state: "hidden" });
    console.log(
      "PASS Property Explorer",
      width,
      "docked toolbar, keyboard focus, independent fuel colors, filtering and property details",
    );
  }
  if (!newLeadOnly && !process.env.CRM_QA_INQUIRIES_ONLY) {
    await page.setViewportSize({ width: 390, height: 780 });
    await page.goto("http://127.0.0.1:5187/?mode=explorer");
    await page.getByTestId("explorer-map").waitFor();
    const refresh = await page.evaluate(async () => {
      const map = document.querySelector('[data-testid="explorer-map"]');
      let calls = 0;
      window.sessionFault = () => {
        calls++;
        if (calls === 1) return new Promise(() => {});
        if (calls === 2) throw new TypeError("Load failed");
      };
      await window.refreshSessionSummary();
      delete window.sessionFault;
      return { calls, retained: map.isConnected };
    });
    assert.deepEqual(refresh, { calls: 3, retained: true });
    console.log("PASS Mobile map stays mounted through a session timeout and connection failure");
    await page.getByRole("button", { name: "Open live tracking" }).click();
    const live = page.getByRole("complementary", { name: "Live sales tracking" });
    await live.getByRole("button", { name: /Gas Test Street/ }).click();
    await live.getByText("Viewing home").waitFor();
    await live.getByRole("button", { name: "Back to salesperson" }).click();
    await live.getByText("Following").waitFor();
    await page.getByRole("button", { name: "Collapse live tracking" }).click();
    await live.waitFor({ state: "hidden" });
    console.log("PASS Admin tracking, home focus, return and collapse");
    const recovery = await page.evaluate(async () => {
      let calls = 0;
      window.sessionFault = () => (++calls === 1 ? new Response(null, { status: 401 }) : undefined);
      await window.refreshSessionSummary();
      delete window.sessionFault;
      return { calls, refreshes: window.refreshCount };
    });
    assert.deepEqual(recovery, { calls: 2, refreshes: 1 });
    await page.getByTestId("explorer-map").waitFor();
    console.log("PASS Returned 401 refreshes once and retains the workspace");
    const deniedCalls = await page.evaluate(async () => {
      let calls = 0;
      window.sessionFault = () => {
        calls++;
        throw new Error("Permission denied");
      };
      await window.refreshSessionSummary();
      return calls;
    });
    assert.equal(deniedCalls, 1);
    await page.getByText("Unable to load workspace").waitFor();
    assert.equal(await page.getByTestId("explorer-map").count(), 0);
    console.log("PASS Workspace closes immediately on denied access");
    await page.route("**/auth?reauth=1", (route) =>
      route.fulfill({ contentType: "text/html", body: "Sign in again" }),
    );
    await page.goto("http://127.0.0.1:5187/?mode=explorer");
    await page.getByTestId("explorer-map").waitFor();
    await page.evaluate(() => {
      window.sessionFault = () => new Response(null, { status: 401 });
      void window.refreshSessionSummary();
    });
    await page.waitForURL("**/auth?reauth=1");
    console.log("PASS Repeated session rejection leaves the workspace for sign-in");
    await page.addInitScript(() => {
      if (!location.search.includes("blocked=true")) return;
      Object.defineProperty(navigator.permissions, "query", {
        value: async () => ({ state: "denied" }),
      });
      Object.defineProperty(navigator.geolocation, "getCurrentPosition", {
        value: (_, fail) => fail({ code: 1 }),
      });
    });
    await page.goto("http://127.0.0.1:5187/?mode=explorer-sales&blocked=true");
    const permission = page.getByRole("dialog", { name: "Enable Sales location" });
    await permission.getByText(/Location is blocked/).waitFor();
    await permission.getByRole("button", { name: "Retry location" }).click();
    await page.getByRole("status").filter({ hasText: "Location is blocked" }).waitFor();
    assert.equal(await page.getByTestId("explorer-map").count(), 0);
    console.log("PASS Sales permission denial and retry keep the map gated");
    await page.context().grantPermissions(["geolocation"]);
    await page.context().setGeolocation({ longitude: -71.344, latitude: 42.6 });
    for (const width of [320, 1440]) {
      await page.setViewportSize({ width, height: 840 });
      await page.goto("http://127.0.0.1:5187/?mode=explorer&superAdmin=" + (width === 1440));
      await page.evaluate(() => {
        const geo = navigator.geolocation;
        const watch = geo.watchPosition.bind(geo);
        const clear = geo.clearWatch.bind(geo);
        window.qaWatches = new Set();
        geo.watchPosition = (...args) => {
          const id = watch(...args);
          window.qaWatches.add(id);
          return id;
        };
        geo.clearWatch = (id) => {
          window.qaWatches.delete(id);
          clear(id);
        };
      });
      const mine = page.getByRole("button", { name: "My assignments", exact: true });
      const all = page.getByRole("button", { name: "All households", exact: true });
      await all.waitFor();
      assert.equal(await all.getAttribute("aria-pressed"), "true");
      await mine.click();
      const panel = page.getByRole("complementary", { name: "Property details and results" });
      await panel.getByRole("heading", { name: "Remote Test Property" }).waitFor();
      assert.equal(await page.evaluate(() => window.qaAssignmentRequest.owner), "mine");
      await page.getByRole("button", { name: "Next household" }).click();
      await panel.getByRole("heading", { name: "Gas Test Street" }).waitFor();
      await panel.getByRole("button", { name: "Start tracking" }).click();
      const sheet = page.getByRole("region", { name: "Household navigation" });
      await page.getByRole("button", { name: "Route overview" }).click();
      await page.getByRole("button", { name: "Recenter on my location" }).click();
      await page.evaluate(() => window.qaPanExplorer());
      await page.waitForTimeout(500);
      assert.equal(await page.locator("[data-property-loading]").count(), 0);
      assert.equal(await sheet.getByRole("combobox").inputValue(), "gas");
      assert.equal(await page.evaluate(() => Boolean(window.qaShared)), false);
      await sheet.getByRole("button", { name: "Visit & details" }).click();
      await panel.getByText("Log a visit", { exact: true }).waitFor();
      assert.equal(await page.evaluate(() => window.qaWatches.size), 1);
      if (width === 1440) {
        await panel.getByRole("button", { name: "No one home" }).click();
        await panel.getByRole("button", { name: "Save visit" }).click();
        await page.waitForFunction(
          () => window.qaVisit?.leadId === "gas" && window.qaVisit.action === "missed",
        );
        assert(
          await page.evaluate(
            () =>
              Boolean(window.qaObservedUpdate) &&
              window.qaVisit.captured === window.qaObservedUpdate,
          ),
        );
      }
      await all.click();
      await page.waitForFunction(() => window.qaWatches.size === 0);
      await panel.waitFor({ state: "hidden" });
      assert.equal(await sheet.count(), 0);
      assert.equal(await page.getByRole("button", { name: "Route overview" }).count(), 0);
      assert.equal(await page.getByRole("region", { name: "My assigned pre-leads" }).count(), 0);
      console.log("PASS Admin personal queue, GPS, visit controls and return", width);
    }
    for (const width of [320, 390, 563, 1440]) {
      await page.setViewportSize({ width, height: 780 });
      await page.goto("http://127.0.0.1:5187/?mode=explorer-sales");
      assert.equal(await page.getByRole("group", { name: "Household map view" }).count(), 0);
      const panel = page.getByRole("complementary", { name: "Property details and results" });
      const sheet = page.getByRole("region", { name: "Household navigation" });
      await panel.getByRole("heading", { name: "Remote Test Property" }).waitFor();
      await page.getByRole("button", { name: "Next household" }).click();
      await panel.getByRole("heading", { name: "Gas Test Street" }).waitFor();
      await panel.getByRole("button", { name: "Start tracking" }).click();
      await page.getByRole("button", { name: "Route overview" }).click();
      await page.getByRole("button", { name: "Recenter on my location" }).click();
      await page.evaluate(() => window.qaPanExplorer());
      await page.waitForTimeout(500);
      assert.equal(await page.locator("[data-property-loading]").count(), 0);
      assert.equal(await sheet.getByRole("combobox").inputValue(), "gas");
      assert(await sheet.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
      await sheet.getByRole("button", { name: "Visit & details" }).click();
      await panel.getByRole("button", { name: "Household navigation" }).click();
      if (width >= 1024) {
        await sheet.getByRole("heading", { name: "Assigned households" }).waitFor();
        assert.equal(
          await sheet.getByRole("button", { name: "Collapse household navigation" }).count(),
          0,
        );
        const box = await sheet.boundingBox();
        const mapBox = await page.getByTestId("explorer-map").boundingBox();
        assert(box.x >= mapBox.x + mapBox.width - 1 && box.height >= mapBox.height - 1);
      } else {
        await sheet.getByRole("button", { name: "Collapse household navigation" }).click();
        await sheet.getByRole("button", { name: "Open household navigation" }).click();
      }
      if (width === 390) {
        await page.waitForFunction(
          () => window.qaShared?.route?.stops[0]?.label === "Gas Test Street",
        );
        await page.evaluate(() => {
          window.qaSharingFails = true;
          window.dispatchEvent(new Event("focus"));
        });
        await sheet.getByText(/Location sharing failed/).waitFor();
        assert(await page.getByRole("button", { name: "Recenter on my location" }).isVisible());
      }
      if (width === 320) {
        await sheet.getByRole("button", { name: "Log contact" }).click();
        const dialog = page.getByRole("dialog", { name: "Log contact" });
        assert(await dialog.getByRole("radio", { name: "Not Contacted" }).isDisabled());
        assert(await dialog.getByRole("radio", { name: "Contacted Current" }).isDisabled());
        const saveUpdate = dialog.getByRole("button", { name: "Save update" });
        assert(await saveUpdate.isDisabled());
        await dialog.getByText("Recent outreach").click();
        await dialog.getByText("Discussed next visit").waitFor();
        await dialog.getByText("Recent outreach").click();
        await dialog.getByRole("radio", { name: "Follow-Up Required" }).check();
        const due = dialog.locator('input[type="date"]');
        await due.fill("2000-01-01");
        assert(await saveUpdate.isDisabled());
        await due.fill("2099-01-01");
        assert(await saveUpdate.isEnabled());
        await dialog.getByRole("radio", { name: "Contacted Current" }).check();
        assert(await saveUpdate.isDisabled());
        await dialog.getByText("Add a call, text or visit", { exact: false }).click();
        await dialog.getByLabel("Contact method").selectOption("visit");
        await dialog.getByLabel("Contact result").selectOption("Completed");
        assert(await dialog.getByRole("radio", { name: "Visited" }).isChecked());
        await dialog.getByLabel("Contact result").selectOption("No one home");
        assert(await dialog.getByRole("radio", { name: "Contacted Current" }).isChecked());
        await page.keyboard.press("Escape");
        await dialog.waitFor({ state: "hidden" });
      }
      if (width === 563) {
        await sheet.getByRole("button", { name: "Visit & details" }).click();
        await panel.getByRole("button", { name: "No one home" }).click();
        await panel.getByRole("button", { name: "Save visit" }).click();
        await page.waitForFunction(
          () => window.qaVisit?.leadId === "gas" && window.qaVisit.action === "missed",
        );
        assert(
          await page.evaluate(
            () =>
              Boolean(window.qaObservedUpdate) &&
              window.qaVisit.captured === window.qaObservedUpdate,
          ),
        );
        assert.equal(await sheet.getByRole("combobox").inputValue(), "");
        assert.equal(await page.getByTestId("explorer-map").getAttribute("data-route"), null);
      }
      await sheet.getByText("Direction options").click();
      await sheet.getByRole("button", { name: "End directions" }).click();
      await sheet.waitFor({ state: "hidden" });
      assert.equal(await page.getByTestId("explorer-map").getAttribute("data-route"), null);
      console.log("PASS Sales tracking, recenter, details and return", width);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("http://127.0.0.1:5187/?mode=explorer-sales");
    const map = page.getByTestId("explorer-map");
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="explorer-map"]')?.getAttribute("data-visible") ===
        "Gas Test Street",
    );
    assert.equal(await page.evaluate(() => window.qaAssignmentRequest.owner), "mine");
    assert.equal(await page.evaluate(() => window.qaNearbyReads ?? 0), 0);
    const review = page.getByRole("navigation", { name: "Assigned household navigation" });
    const panel = page.getByRole("complementary", { name: "Property details and results" });
    await panel.getByRole("heading", { name: "Remote Test Property" }).waitFor();
    await review.getByRole("button", { name: "Next household" }).click();
    await panel.getByRole("heading", { name: "Gas Test Street" }).waitFor();
    await page.getByRole("button", { name: "Filters", exact: true }).click();
    await page.getByRole("dialog", { name: "Property filters" }).waitFor();
    assert.equal(await page.getByLabel("Sales owner", { exact: true }).count(), 0);
    await page.getByLabel("CRM stage", { exact: true }).selectOption("lead");
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="explorer-map"]')?.getAttribute("data-visible") === "",
    );
    console.log("PASS Sales Explorer scope and lead-stage filter");
  }
  for (const width of newLeadOnly || process.env.CRM_QA_EXPLORER_ONLY ? [] : [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("http://127.0.0.1:5187/?mode=inquiries");
    const workspace = page.getByRole("main");
    await workspace.getByText(/No households yet/).waitFor();
    assert.equal(await workspace.getByRole("heading", { name: "Incoming inquiries" }).count(), 0);
    assert(await workspace.evaluate((element) => element.scrollWidth <= element.clientWidth + 1));
    const mapLink = workspace.getByRole("link", { name: "My assignments", exact: true });
    await mapLink.hover();
    await mapLink.focus();
    const search = workspace.getByRole("textbox", { name: "Search households" });
    await search.pressSequentially("Main", { delay: 20 });
    await workspace.getByRole("button", { name: "Details for Sample contact" }).first().waitFor();
    await workspace.getByRole("button", { name: "Details for Sample contact" }).first().click();
    const crm = page.getByRole("dialog");
    const checkDrawer = async (dialog) => {
      const facts = dialog.getByRole("heading", { name: "Property details", exact: true });
      await facts.waitFor();
      const rect = await dialog.evaluate((el) => ({
        width: el.offsetWidth,
        height: el.offsetHeight,
      }));
      assert(rect.width <= width && rect.height <= 800);
      assert(
        await facts.evaluate((el) => {
          const grid = el.closest("section").querySelector("dl");
          return grid.scrollWidth <= grid.clientWidth + 1;
        }),
      );
      assert(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
      return rect.width;
    };
    const crmWidth = await checkDrawer(crm);
    await crm.getByText("Recent outreach").click();
    await crm.getByRole("button", { name: "View on map" }).click();
    const checkOutline = async (container, address) => {
      const region = container.getByRole("region", { name: "Map of " + address });
      const streets = region.getByRole("button", { name: "Streets", exact: true });
      await region.locator("canvas.mapboxgl-canvas").waitFor();
      assert.equal(styles.at(-1), "satellite-streets-v12");
      await streets.click();
      const satellite = region.getByRole("button", { name: "Satellite", exact: true });
      await satellite.waitFor();
      assert.equal(styles.at(-1), "streets-v12");
      await satellite.click();
      await region.getByRole("button", { name: "Center on property" }).click();
      assert.equal(styles.at(-1), "satellite-streets-v12");
    };
    await checkOutline(crm, "Gas Test Street");
    await page.keyboard.press("Escape");
    await crm.waitFor({ state: "hidden" });
    await search.fill("");
    await workspace.getByText(/No households yet/).waitFor();
    assert.deepEqual(await page.evaluate(() => window.qaHouseholdReads), ["", "Main"]);
    assert.deepEqual(await page.evaluate(() => window.qaParcelReads ?? []), []);
    console.log("PASS Debounced search, cached clear, no owner or map prefetch at", width);
    const base = "http://127.0.0.1:5187/?mode=preleads";
    await page.goto(base);
    await workspace.getByText(/No households yet/).waitFor();
    const checkBar = async () => {
      const bar = workspace.getByRole("navigation", { name: "Pre-Leads workspace" });
      await bar.waitFor();
      const layout = await bar.evaluate((el) => {
        const first = el.querySelector("a").getBoundingClientRect();
        const active = el.querySelector('[aria-current="page"]');
        return {
          left: Math.round(first.left - el.getBoundingClientRect().left),
          height: el.clientHeight,
          radius: parseFloat(getComputedStyle(active).borderRadius),
          background: getComputedStyle(active).backgroundColor,
        };
      });
      if (width >= 1024) assert.equal(layout.left, 0);
      assert(layout.radius > 0 && layout.height >= 44);
      return layout;
    };
    const householdBar = await checkBar();
    assert.equal(await page.getByTestId("explorer-map").count(), 0);
    await workspace.getByRole("link", { name: "Discover Properties" }).waitFor();
    await page.goto(base + "&view=discover&superAdmin=" + (width === 1440));
    const town = workspace.getByRole("combobox", { name: "Massachusetts town" });
    await town.waitFor();
    assert.deepEqual(await checkBar(), householdBar);
    assert.equal(await page.evaluate(() => window.qaCatalog?.length ?? 0), 0);
    await town.selectOption("56");
    await workspace.getByRole("button", { name: /Gas Test Street/ }).waitFor();
    assert.equal(await page.evaluate(() => window.qaCatalog[0].summaryOnly), true);
    assert.deepEqual(await page.evaluate(() => window.qaParcelReads ?? []), []);
    await workspace.getByRole("button", { name: "Next", exact: true }).click();
    const oil = workspace.getByRole("button", { name: /Oil Test Street/ });
    await oil.click();
    const sheet = page.getByRole("dialog");
    await sheet.getByRole("button", { name: "Assign owner", exact: true }).waitFor();
    assert.equal(await page.getByTestId("explorer-map").count(), 0);
    assert.equal(await checkDrawer(sheet), crmWidth);
    await sheet.getByRole("button", { name: "View on map" }).click();
    await checkOutline(sheet, "Oil Test Street");
    assert(await sheet.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    await page.keyboard.press("Escape");
    await sheet.waitFor({ state: "hidden" });
    await oil.waitFor();
    assert(await workspace.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    await page.goto(base + "&view=properties");
    await page.getByTestId("explorer-map").waitFor();
    assert.deepEqual(await checkBar(), householdBar);
    assert.equal(
      await page.getByRole("button", { name: "All households", exact: true }).count(),
      0,
    );
    await (
      width < 640
        ? page.getByRole("button", { name: "Open live tracking" })
        : page.getByRole("switch", { name: "Live sales tracking" })
    ).waitFor();
    if (width === 1440) {
      for (const view of ["evaluations", "performance"]) {
        await page.goto(base + "&view=" + view);
        assert.deepEqual(await checkBar(), householdBar);
        await workspace
          .locator(
            'nav[aria-label="Pre-Leads workspace"] a[aria-current="page"][href*="view=' +
              view +
              '"]',
          )
          .waitFor();
      }
    }
    await page.goto(base + "-sales&view=discover");
    const prompt = page.getByRole("dialog", { name: "Enable Sales location" });
    await prompt
      .or(workspace.getByRole("link", { name: "Map", exact: true }))
      .first()
      .waitFor();
    if (await prompt.isVisible()) await prompt.getByRole("button", { name: "Close" }).click();
    await workspace.getByText(/No households yet/).waitFor();
    assert.equal(await workspace.getByRole("link", { name: "Discover Properties" }).count(), 0);
    await workspace.getByRole("link", { name: "Map", exact: true }).waitFor();
    await checkBar();
    console.log(
      "PASS Admin default list, discovery, single map, tracking access and Sales scope",
      width,
    );
    console.log("PASS Legacy inquiries link opens the Households view at", width);
  }
  if (!process.env.CRM_QA_EXPLORER_ONLY && !process.env.CRM_QA_INQUIRIES_ONLY) {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.context().grantPermissions(["geolocation"]);
    await page.context().setGeolocation({ longitude: -71.344, latitude: 42.6 });
    await page.goto("http://127.0.0.1:5187/?mode=new-lead");
    await page.getByRole("button", { name: "New lead" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByText("Find property", { exact: true }).waitFor();
    assert.equal(await dialog.getByLabel("Property address", { exact: true }).count(), 0);
    await dialog.getByRole("button", { name: "Enter details manually" }).click();
    assert.equal(await dialog.getByText("Service", { exact: true }).count(), 0);
    await dialog
      .getByLabel("Property address", { exact: true })
      .fill("10 Pilot Street, Chelmsford");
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
