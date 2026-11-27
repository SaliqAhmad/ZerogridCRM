// Local component QA with synthetic data. No Supabase requests or CRM writes.
// Install the optional test runtime: npm install --prefix tmp/mobile-qa --no-save playwright-core
import { build } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { chromium, devices } from "./node_modules/playwright-core/index.mjs";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve, basename } from "node:path";
import { gzipSync } from "node:zlib";
import assert from "node:assert/strict";
import { decode } from "fast-png";
import { pathToFileURL } from "node:url";
const root = resolve("tmp/mobile-qa/openstreetmap-qa");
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
    yearBuilt: 1940, owner: "QA Property Owner",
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
  getParcelMunicipalities: [{type:"Feature",geometry:{type:"Polygon",coordinates:[[[-71.38,42.58],[-71.32,42.58],[-71.32,42.62],[-71.38,42.62],[-71.38,42.58]]]},properties:{id:56,name:"Chelmsford"}}],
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
              return "export const getPropertyAssignments=async({data})=>{window.crmRequests=(window.crmRequests||[]).concat(data);return [];};";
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
            if (n === "listTownParcelFuels") return "export const listTownParcelFuels=async()=>({unavailable:false,rows:[{parcel_key:JSON.stringify([56,'snapshot-1','1']),fuel:'gas'}]});";
            if (n === "suggestParcelAddresses") return "export const suggestParcelAddresses=async({data})=>{window.suggestions=data.search;if(data.search.includeTowns && data.search.text.toLowerCase().startsWith('wob'))return [{kind:'town',text:'Woburn',magicKey:'town:347'}];return [{text:'11 Test Street, Chelmsford, MA',magicKey:'qa-suggestion'}];};";
            if (n === "getTownParcelSnapshot")
              return "export const getTownParcelSnapshot=async({data})=>{window.snapshotRequests=(window.snapshotRequests||[]).concat(data);return {version:'qa-'+data.townId,urls:[0,1,2].map(i=>'https://crm-preview.test/snapshot/'+data.townId+'/'+i),recordCount:3,publishedAt:'2026-11-01',fiscalYearMin:2026,fiscalYearMax:2026};};";
            if (n === "getTownParcelPage")
              return "export const getTownParcelPage=async({data})=>{window.townRequests=(window.townRequests||[]).concat(data.after);const end=Math.min(data.after+500,11063);const features=Array.from({length:end-data.after},(_,index)=>{const id=data.after+index+1;if(id<4)return values.queryParcels.collection.features[id-1];const col=(id-4)%115,row=Math.floor((id-4)/115),x=-71.382+col*.00049,y=42.577+row*.00045;const base=values.queryParcels.collection.features[0];return {...base,geometry:{type:'Polygon',coordinates:[[[x,y],[x+.00044,y],[x+.00044,y+.00041],[x,y+.00041],[x,y]]]},properties:{...base.properties,objectId:id,key:'town-q-'+id,footprint:'town-q-'+id,address:id+' Test Street'}}});return {features,next:end<11063?end:null};};";
            if (n === "getParcelMapRoads")
              return "export const getParcelMapRoads=async({data,signal})=>{window.roadRequests=(window.roadRequests||[]).concat(data);const reply=await fetch('/qa-roads?payload='+encodeURIComponent(JSON.stringify(data)),{signal});if(!reply.ok)throw new Error('Road error');return reply.json();};";
            if (n === "getParcelMunicipalities") return "export const getParcelMunicipalities=async({data,signal})=>{const reply=await fetch('/qa-boundaries?payload='+encodeURIComponent(JSON.stringify(data)),{signal});if(!reply.ok)throw new Error('Boundary error');return reply.json();};";
            if (n === "queryParcels")
              return "export const queryParcels=async({data,signal})=>{window.parcelRequests=(window.parcelRequests||[]).concat(data);const reply=await fetch('/qa-parcels?payload='+encodeURIComponent(JSON.stringify(data)),{signal});if(!reply.ok)throw new Error('Parcel error');return reply.json();};";
            if (n === "listParcelFuels")
              return "export const listParcelFuels=async({data})=>({unavailable:false,rows:data.keys.slice(0,3).map(parcel_key=>({parcel_key,fuel:'gas'}))});";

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

const out = resolve(root, 'canvas-explorer-dist');
await build({configFile:false,root,publicDir:false,plugins:[plugin,react(),tailwind()],resolve:{alias:{'@':resolve('src')}},build:{outDir:out}});
const adapter = resolve(root, "public-parcel-adapter.ts");
writeFileSync(adapter, 'export {fetchParcels,fetchMunicipalityOverview} from "@/lib/parcels.server"; export {readMapRoads} from "@/lib/parcel-scope.server";');
const serverOut = resolve(root, "server");
await build({configFile:false,root,publicDir:false,resolve:{alias:{"@":resolve("src")}},build:{ssr:adapter,outDir:serverOut}});
const {fetchParcels,fetchMunicipalityOverview,readMapRoads}=await import(pathToFileURL(resolve(serverOut,"public-parcel-adapter.js")));
const pelhamId=(await fetchParcels({mode:"town",town:"Pelham"})).townId;
const [pelham]=await fetchMunicipalityOverview(pelhamId);
const pelhamPoints=pelham.geometry.coordinates.flat(pelham.geometry.type==="Polygon"?1:2);
const pelhamLocation=[0,1].map(i=>(Math.min(...pelhamPoints.map(p=>p[i]))+Math.max(...pelhamPoints.map(p=>p[i])))/2);
const browser=await chromium.launch({
  executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless:true,
  args:["--enable-unsafe-swiftshader","--use-angle=swiftshader"],
});
try {
  for(const [name,id,location,width,blocked] of [["Pelham",pelhamId,null,1440,false],["Pelham",pelhamId,null,390,true],["Woburn",347,null,390,false],["Boston",35,null,390,false]]){
    const page=await browser.newPage({viewport:{width,height:850},deviceScaleFactor:2,hasTouch:true,isMobile:width<500});
    const errors=[], tileResponses=[];
    page.on("pageerror",error=>errors.push(error.message));
    page.on("response",response=>{
      const url=new URL(response.url());
      if(url.hostname==="tiles.openfreemap.org" && /\/\d+\/\d+\/\d+\.(pbf|mvt)$/.test(url.pathname) && response.ok()){
        const [z,x,y]=url.pathname.split("/").slice(-3).map(part=>parseInt(part,10));
        tileResponses.push({z,x,y,at:Date.now()});
      }
    });
    await page.route("**/*",async route=>{
      const url=new URL(route.request().url());
      if(url.hostname==="tiles.openfreemap.org")return blocked ? route.abort() : route.continue();
      if(url.hostname!=="crm-preview.test")return route.abort();
      if(url.pathname.startsWith("/qa-")){
        const data=JSON.parse(url.searchParams.get("payload"));
        try {
          const result=url.pathname==="/qa-boundaries"
            ? await fetchMunicipalityOverview(data.townId)
            : url.pathname==="/qa-roads" ? await readMapRoads(data.bounds,data.detail) : await fetchParcels(data.query,data.townId);
          if(data.query?.mode==="viewport" && result.collection.features.length){
            const relevant=result.collection.features.filter(f=>f.properties.key);
            if(relevant.length) assert.ok(relevant.every(f=>f.properties.townId===id));
          }
          return route.fulfill({json:result});
        }catch(error){
          console.log("Live MassGIS request failed",error.message);
          return route.fulfill({status:502,body:error.message});
        }
      }
      const file=url.pathname==="/"?"/index.html":url.pathname;
      return /\.(html|js|css)$/.test(file) ? route.fulfill({path:out+file}) : route.abort();
    });
    await page.addInitScript(()=>{
      const original=CanvasRenderingContext2D.prototype.setTransform;
      CanvasRenderingContext2D.prototype.setTransform=function(...args){
        if(typeof args[0]==="number" && args[0]>10000)window.parcelTransform=args;
        return original.apply(this,args);
      };
      const fill=CanvasRenderingContext2D.prototype.fill;
      CanvasRenderingContext2D.prototype.fill=function(...args){
        if(this.fillStyle==="rgba(156, 198, 113, 0.1)")window.activeTownPainted=true;
        if(this.fillStyle==="rgba(156, 198, 113, 0.05)")window.streetLayerReady=true;
        return fill.apply(this,args);
      };
      const stroke=CanvasRenderingContext2D.prototype.stroke;
      CanvasRenderingContext2D.prototype.stroke=function(...args){
        if((this.strokeStyle==="#fff0bf"||this.strokeStyle==="#fcfbf5")&&args[0] instanceof Path2D){
          const empty=new Path2D();empty.addPath(args[0]);
          // Road data arrival is checked independently in the fixture route.
          window.backupRoadsPainted=true;
        }
        return stroke.apply(this,args);
      };
    });
    try{
      const started=Date.now();
      await page.goto("https://crm-preview.test/?mode=explorer");
      const map=page.locator("canvas[aria-label^='Massachusetts parcel map']");
      const town=page.getByRole("combobox",{name:"Select a city or town"});
      const search=page.getByRole("search",{name:"Find a property"}).getByRole("combobox");
      await map.waitFor();
      assert.equal(await town.inputValue(),"");
      assert.ok((await search.boundingBox()).y<(await map.boundingBox()).y);
      if(!blocked){
      await page.waitForFunction(()=>window.streetLayerReady);
      const basemap=page.locator(".maplibregl-map");
      assert.deepEqual(await basemap.boundingBox(),await map.boundingBox());
      const pixelsWithStreets=decode(await map.screenshot({scale:"css"}));
      await basemap.evaluate(el=>el.style.visibility="hidden");
      const pixelsWithoutStreets=decode(await map.screenshot({scale:"css"}));
      await basemap.evaluate(el=>el.style.visibility="");
      let changedPixels=0;
      for(let i=0;i<pixelsWithStreets.data.length;i+=pixelsWithStreets.channels){
        if(Math.abs(pixelsWithStreets.data[i]-pixelsWithoutStreets.data[i])+Math.abs(pixelsWithStreets.data[i+1]-pixelsWithoutStreets.data[i+1])+Math.abs(pixelsWithStreets.data[i+2]-pixelsWithoutStreets.data[i+2])>12)changedPixels++;
      }
      const basemapCoverage=changedPixels/(pixelsWithStreets.width*pixelsWithStreets.height);
      assert.ok(basemapCoverage>.06,`Statewide basemap rendered only ${basemapCoverage} of pixels`);
      assert.ok(basemapCoverage<.75,`Massachusetts mask should cover surrounding states (${basemapCoverage})`);
      }
      assert.equal(await page.evaluate(()=>window.parcelRequests),undefined);
      if(width===1440){
        await page.evaluate(location=>{
          const canvas=document.querySelector("canvas[aria-label^='Massachusetts parcel map']");
          const b=canvas.getBoundingClientRect(), [scale,,,,dx,dy]=window.parcelTransform;
          const dpr=Math.min(devicePixelRatio,2);
          const projectY=lat=>(1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)/2-.37;
          const x=b.left+((location[0]+72)/360*scale+dx)/dpr;
          const y=b.top+(projectY(location[1])*scale+dy)/dpr;
          for(let i=0;i<9;i++)canvas.dispatchEvent(new WheelEvent("wheel",{clientX:x,clientY:y,deltaY:-240,cancelable:true}));
        },pelhamLocation);
      }else{
        await search.fill(name);
        await search.press("Enter");
      }
      await page.waitForFunction(id=>document.querySelector('select[aria-label="Select a city or town"]').value===String(id),id);
      if(blocked){
        await page.getByRole("button",{name:"Retry streets"}).waitFor();
        await page.waitForFunction(()=>window.roadRequests?.length);
      }else{
        await page.waitForFunction(()=>window.activeTownPainted);
        assert.equal(await page.getByRole("button",{name:"Retry streets"}).count(),0);
      }
      const viewportStarted=Date.now();
      if(location) await page.evaluate(({location,steps})=>{
        const canvas=document.querySelector("canvas[aria-label^='Massachusetts parcel map']");
        const b=canvas.getBoundingClientRect(), [scale,,,,dx,dy]=window.parcelTransform;
        const dpr=Math.min(devicePixelRatio,2);
        const projectY=lat=>(1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)/2-.37;
        const x=b.left+((location[0]+72)/360*scale+dx)/dpr;
        const y=b.top+(projectY(location[1])*scale+dy)/dpr;
        for(let i=0;i<steps;i++)canvas.dispatchEvent(new WheelEvent("wheel",{clientX:x,clientY:y,deltaY:-240,cancelable:true}));
      },{location,steps:id===35?6:4});
      else await page.waitForFunction(id=>window.parcelRequests?.some(request=>request.townId===id && request.query.mode==="viewport"),id);
      await page.getByRole("button",{name:"Results",exact:true}).tap();
      const panel=page.getByRole("complementary",{name:"Property details and results"});
      const row=panel.locator("button[data-parcel-result]").first();
      await row.waitFor().catch(async error=>{
        console.log(name,await page.evaluate(()=>window.parcelRequests),await panel.innerText(),tileResponses);
        throw error;
      });
      const parcelsMs=Date.now()-viewportStarted;
      if(id!==pelhamId){
      await page.getByRole("button",{name:"Heating fuel",exact:true}).tap();
      await page.getByRole("checkbox",{name:"Gas",exact:true}).check();
      await page.keyboard.press("Escape");
      await panel.getByText(/\d+ parcels with fuel/).waitFor();
      await row.waitFor();
      }
      await row.tap();
      await page.waitForFunction(()=>window.crmRequests?.some(r=>r.key));
      if(!blocked)assert.ok(tileResponses.some(({z})=>z>=13),JSON.stringify(tileResponses));
      else await page.waitForFunction(()=>window.backupRoadsPainted && window.roadRequests?.some(r=>r.detail));
      assert.deepEqual(errors,[]);
      if(!blocked)assert.equal(await page.evaluate(()=>window.roadRequests),undefined);
      console.log(JSON.stringify({town:name,width,blocked,streetTiles:tileResponses.length,parcelsMs}));
    }finally{await page.close();}
  }
}finally{await browser.close();}
