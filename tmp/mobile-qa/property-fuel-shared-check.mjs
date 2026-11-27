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
const root = resolve("tmp/mobile-qa/property-card-stored-qa");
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
        [-71.35 + index * 0.00023, 42.6],
        [-71.3499 + index * 0.00023, 42.6],
        [-71.3499 + index * 0.00023, 42.601],
        [-71.35 + index * 0.00023, 42.6],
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
              return "export const filterMapPropertyAssignments=async({data})=>{ window.qaCrmFilter=data;const assignments={[JSON.stringify([56,'qa-0','1'])]:['A','prelead'],[JSON.stringify([56,'qa-1','2'])]:['B','lead']};const owner=data.owner==='mine'?'A':data.owner;return {keys:data.keys.filter(k=>{const row=assignments[k];return row?(owner==='all'||owner===row[0])&&(data.stage==='all'||data.stage===row[1]):owner==='unassigned'&&data.stage==='all';})}; };";
            if (n === "listAssignedMapProperties")
              return "export const listAssignedMapProperties=async({data})=>{window.qaAssignmentRequest=data;const gas=values.queryParcels.collection.features[0];const remote={...gas,properties:{...gas.properties,key:'qa-remote',footprint:'remote',objectId:44,address:'Remote Test Property'},geometry:{...gas.geometry,coordinates:gas.geometry.coordinates.map(r=>r.map(([x,y])=>[x-1,y]))}};return data.stage==='lead'?{parcels:[],records:[],geometryUnavailable:false}:{parcels:[gas,remote],records:[{id:'remote',name:'Remote assignment',isPrelead:true,followupDue:true,parcelKeys:['qa-remote']},{id:'gas',name:'Local assignment',isPrelead:true,followupDue:false,parcelKeys:['qa-0']},{id:'unmapped',name:'Unmapped assignment',isPrelead:true,followupDue:false,parcelKeys:[]}],geometryUnavailable:false};};";
            if (n === "listTownParcelFuels") return "export const listTownParcelFuels=async()=>{window.qaFuelReads=(window.qaFuelReads||0)+1;return {unavailable:false,rows:[{parcel_key:JSON.stringify([56,'qa-0','1']),fuel:'gas'},{parcel_key:JSON.stringify([56,'qa-2','3']),fuel:'oil'}]};};";
            if (n === "suggestParcelAddresses") return "export const suggestParcelAddresses=async({data})=>{window.suggestions=data.search;if(data.search.includeTowns && data.search.text.toLowerCase().startsWith('wob'))return [{kind:'town',text:'Woburn',magicKey:'town:347'}];return [{text:'11 Test Street, Chelmsford, MA',magicKey:'qa-suggestion'}];};";
            if (n === "listParcelTowns") return "export const listParcelTowns=async()=>[{id:56,name:'Chelmsford'},{id:347,name:'Woburn'}];";
            if (n === "getTownParcelSnapshot")
              return "export const getTownParcelSnapshot=async({data})=>{window.snapshotRequests=(window.snapshotRequests||[]).concat(data);if(data.spatialOnly)return null;return {version:'qa-'+data.townId,urls:[0,1,2].map(i=>'https://crm-preview.test/snapshot/'+data.townId+'/'+i),recordCount:3,publishedAt:'2026-11-01',fiscalYearMin:2026,fiscalYearMax:2026};};";
            if (n === "getTownParcelPage")
              return "export const getTownParcelPage=async({data})=>{window.townRequests=(window.townRequests||[]).concat(data.after);const end=Math.min(data.after+500,11063);const features=Array.from({length:end-data.after},(_,index)=>{const id=data.after+index+1;if(id<4)return values.queryParcels.collection.features[id-1];const col=(id-4)%115,row=Math.floor((id-4)/115),x=-71.382+col*.00049,y=42.577+row*.00045;const base=values.queryParcels.collection.features[0];return {...base,geometry:{type:'Polygon',coordinates:[[[x,y],[x+.00044,y],[x+.00044,y+.00041],[x,y+.00041],[x,y]]]},properties:{...base.properties,objectId:id,key:'town-q-'+id,footprint:'town-q-'+id,address:id+' Test Street'}}});return {features,next:end<11063?end:null};};";
            if (n === "getParcelMapRoads")
              return "export const getParcelMapRoads=async({data})=>{window.roadRequest=data;return [{type:'Feature',geometry:{type:'LineString',coordinates:[[-71.352,42.6003],[-71.347,42.6003]]},properties:{name:'MAIN STREET',roadClass:3}}];};";
            if (n === "listParcelFuels") return "export const listParcelFuels=async()=>{window.separateFuelReads=(window.separateFuelReads||0)+1;return {unavailable:false,rows:[{parcel_key:'catalog-1',fuel:'gas'},{parcel_key:'catalog-2',fuel:'electricity'}]};};";
            if (n === "getParcelAssessorRecord") return "export const getParcelAssessorRecord=async()=>{window.assessorReads=(window.assessorReads??0)+1;if(window.assessorResponse)await window.assessorResponse;return window.verifiedRecord??values.getParcelAssessorRecord;};";
            if (n === "getExactPropertyParcel") return "export const getExactPropertyParcel=async({data})=>{window.exactReads=(window.exactReads||[]).concat(data);if(data.text!=='12 Example Street')return null;const parcel=values.queryParcels.collection.features[0];return {...parcel,properties:{...parcel.properties,townId:data.townId,address:data.text}};};";
            if (n === "getPropertyCardParcel") return "export const getPropertyCardParcel=async({data})=>{window.geometryReads=(window.geometryReads||[]).concat(data);const id=data.objectId;const parcel=values.queryParcels.collection.features[0];return {...parcel,id,properties:{...parcel.properties,objectId:id,key:'catalog-'+id,footprint:'catalog-'+id,townId:data.townId,address:id+' Example Street'}};};";
            if (n === "getPropertyCardTowns") return "export const getPropertyCardTowns=async()=>[{id:35,name:'Boston'},{id:56,name:'Chelmsford'},{id:347,name:'Woburn'}];";
            if (n === "getPropertyCards") return "export const getPropertyCards=async({data})=>{window.cardReads=(window.cardReads||[]).concat(data);if(data.offset===24 && window.cardReads.filter(row=>row.offset===24).length<=2) throw new Error('Temporary MassGIS error');if(data.offset===24)await new Promise(r=>setTimeout(r,400));const total=data.text?2:50;const end=Math.min(data.offset+24,total);const features=Array.from({length:end-data.offset},(_,i)=>{const id=data.offset+i+1;const parcel=values.queryParcels.collection.features[0];return {...parcel,id,properties:{...parcel.properties,objectId:id,key:'catalog-'+id,footprint:'catalog-'+id,townId:data.townId,useDescription:id===1?'Single Family Residential':id===2?'Two-Family Residential':'Condo Townhouse',address:id+' '+(data.text||'Example Street')}}});return {cards:features.map(({properties})=>({properties:properties.objectId===3?{...properties,key:'qa-2'}:properties,fuel:properties.objectId===1?(window.updatedFuel||'gas'):properties.objectId===2?'electricity':undefined,snapshot:{version:'a'.repeat(64),chunk:0}})),next:end<total?end:null};};";
            if (n === "getParcelMunicipalities") return "export const getParcelMunicipalities=async({data})=>{window.boundaryReads=(window.boundaryReads||[]).concat(data.townId);const row=values.getParcelMunicipalities[0];return [{...row,properties:{id:data.townId,name:data.townId===347?'Woburn':data.townId===160?'Lowell':data.townId===35?'Boston':'Chelmsford'}}];};";
            if (n === "queryParcels")
              return "export const queryParcels=async({data})=>{const query=data.query;window.parcelRequests=(window.parcelRequests||[]).concat(data);if(query.mode==='viewport' && window.releaseNeighborhood) await window.releaseNeighborhood;if(query.mode==='town')return {...values.queryParcels,townId:query.town.toLowerCase()==='woburn'?347:56,collection:{type:'FeatureCollection',features:[]}};if(query.mode==='detail'){window.qaDetailReads=(window.qaDetailReads||0)+1;await new Promise(r=>setTimeout(r,800));const sample=values.queryParcels.collection.features[query.objectId-1];return {...values.queryParcels,collection:{type:'FeatureCollection',features:[{...sample,properties:{...sample.properties,key:JSON.stringify([data.townId,'qa-'+(query.objectId-1),String(query.objectId)])}}]}};}if(query.mode==='search'){await new Promise(r=>setTimeout(r,220));if(query.term.startsWith('Missing'))return {...values.queryParcels,collection:{type:'FeatureCollection',features:[]}};}const id=query.mode==='search'?(query.town==='Boston'?35:56):data.townId??56;const features=values.queryParcels.collection.features.map(f=>({...f,properties:{...f.properties,townId:id,town:id===35?'Boston':'Chelmsford'}}));return {...values.queryParcels,collection:{type:'FeatureCollection',features:query.mode==='search'&&query.term.startsWith('12 ')?features.slice(0,1):features}};};";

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
import React from 'react';import {createRoot} from 'react-dom/client';import {QueryClient,QueryClientProvider,focusManager} from '@tanstack/react-query';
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
import {watchSessionChanges} from '@/lib/auth-session-events';
import {syncPropertyCardFuel} from '@/lib/property-card-fuel-cache';
const fixtureClient = new QueryClient({defaultOptions:{queries:{refetchOnWindowFocus:false}}});
const storedSession={user:{id:'qa-user'},refresh_token:'qa-session'};
const authEvent=watchSessionChanges(()=>void fixtureClient.invalidateQueries());
authEvent('INITIAL_SESSION',storedSession);
window.returnToCrm = () => {
  for(const [key,data] of fixtureClient.getQueriesData({queryKey:['property-card-page']})) fixtureClient.setQueryData(key,data,{updatedAt:Date.now()-600000});
  focusManager.setFocused(false);focusManager.setFocused(true);authEvent('SIGNED_IN',storedSession);
};
window.updateWoburnFuel = () => {
  window.updatedFuel='oil';
  syncPropertyCardFuel(fixtureClient,'qa-org',[{parcel_key:'catalog-1',fuel:'oil',checked_at:'2026-11-24',source_url:null}]);
};
function App(){return <QueryClientProvider client={fixtureClient}><WorkspaceShell><ContextProbe/>{mode==='households'?<AssignedHouseholds/>:mode==='tasks'?<TaskRoute.component/>:mode==='lead'?<LeadRoute.component/>:mode==='leads'?<LeadsRoute.component/>:mode?.startsWith('inbox-')?<InboxRoute.component/>:mode==='new-lead'?<NewLeadDialog orgId="qa-org"/>:mode==='inquiries'?<InboxRoute.component/>:mode?.startsWith('explorer')?<div className="flex flex-col" style={{height:800}}><PropertyExplorer/></div>:mode==='chat'?<ChatWorkspace orgId="qa-org" userId="qa-user" initialRoom="qa-general-room"/>:<>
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
const browser=await chromium.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true});
try {
  for(const width of [320,390,1440]){
    const page=await browser.newPage({viewport:{width,height:780},hasTouch:width<500,isMobile:width<500});
    const errors=[];
    page.on("pageerror",error=>errors.push(error.message));
    await page.route("**/*",route=>{
      const url=new URL(route.request().url());
      const file=url.pathname==="/"?"/index.html":url.pathname;
      return url.hostname==="crm-preview.test" && /\.(html|js|css)$/.test(file)
        ? route.fulfill({path:out+file}) : route.abort();
    });
    await page.goto("https://crm-preview.test/?mode=explorer");
    const section=page.getByRole("region",{name:"Massachusetts property explorer"});
    const search=section.getByRole("combobox",{name:"Town, address, or street"});
    const searchButton=section.getByRole("button",{name:"Search",exact:true});
    const cards=section.getByRole("list",{name:"Properties"});
    const cardButtons=cards.getByRole("button");
    const map=section.locator("canvas[aria-label^='Massachusetts parcel map']");
    await section.getByRole("heading",{name:"Search for a household"}).waitFor();
    assert.equal(await cards.count(),0);
    assert.equal(await page.evaluate(()=>window.cardReads),undefined);
    await search.fill("Woburn");
    await searchButton.click();
    await cards.waitFor();
    await cardButtons.nth(0).locator("svg.lucide-house").waitFor();
    await cardButtons.nth(1).locator("svg.lucide-house-plus").waitFor();
    await cardButtons.nth(1).locator("svg.lucide-zap").waitFor();
    await cardButtons.nth(2).getByText("Fuel unknown",{exact:true}).waitFor();
    await section.getByRole("heading",{name:"Properties in Woburn"}).waitFor();
    assert.equal(await cardButtons.count(),24);
    assert.deepEqual(await page.evaluate(()=>window.cardReads.map(({offset})=>offset)),[0]);
    assert.equal(await map.count(),0);
    assert.equal(await page.evaluate(()=>window.parcelRequests),undefined);
    assert.ok(await search.evaluate((input)=>Boolean(input.closest("section").querySelector('[aria-label="Properties"]'))));
    if(width<500){
      const first=await cardButtons.nth(0).boundingBox(), second=await cardButtons.nth(1).boundingBox();
      assert.ok(second.y>first.y && second.x===first.x);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }
    const nav=section.getByRole("navigation",{name:"Property pages"});
    assert.equal(await nav.getByRole("button",{name:"Previous page"}).isDisabled(),true);
    await nav.getByRole("button",{name:"Next page"}).click();
    await nav.getByText("Page 2",{exact:true}).waitFor();
    await section.getByRole("alert").filter({hasText:"Could not load page 2."}).waitFor();
    await section.getByRole("button",{name:"Retry",exact:true}).click();
    await section.getByText("Loading page 2…",{exact:true}).waitFor();
    await cards.getByRole("button",{name:"Show 48 Example Street on map"}).waitFor();
    assert.equal(await cardButtons.count(),24);
    assert.deepEqual(await page.evaluate(()=>window.cardReads.map(({offset})=>offset)),[0,24,24,24]);
    await nav.getByRole("button",{name:"Previous page"}).click();
    await cards.getByRole("button",{name:"Show 1 Example Street on map"}).waitFor();
    await nav.getByRole("button",{name:"Next page"}).click();
    await cards.getByRole("button",{name:"Show 48 Example Street on map"}).waitFor();
    assert.deepEqual(await page.evaluate(()=>window.cardReads.map(({offset})=>offset)),[0,24,24,24]);
    const chosen=cards.getByRole("button",{name:"Show 48 Example Street on map"});
    await chosen.scrollIntoViewIfNeeded();
    const scroll=await chosen.evaluate(button=>button.closest("[class*='overflow-y-auto']").scrollTop);
    assert.ok(scroll>0);
    await page.evaluate(()=>{window.releaseNeighborhood=new Promise(resolve=>{window.releaseNeighborhoodNow=resolve});});
    assert.equal(await page.evaluate(()=>window.geometryReads),undefined);
    await chosen.click();
    await map.waitFor();
    assert.ok(await page.evaluate(()=>window.geometryReads?.length===1 && window.geometryReads[0].objectId===48));
    await page.waitForFunction(()=>window.parcelRequests?.some(({query})=>query.mode==="viewport"));
    assert.equal(await page.evaluate(()=>window.snapshotRequests),undefined);
    assert.equal(await page.evaluate(()=>window.townRequests),undefined);
    await section.getByText("Loading nearby properties…",{exact:true}).waitFor();
    await page.evaluate(()=>{window.releaseNeighborhoodNow();delete window.releaseNeighborhood;});
    await section.getByText("Loading nearby properties…",{exact:true}).waitFor({state:"hidden"});
    const firstBounds=await page.evaluate(()=>window.parcelRequests.find(({query})=>query.mode==="viewport").query.bounds);
    assert.ok(firstBounds[2]-firstBounds[0]<0.03);
    assert.ok(firstBounds[0]<=-71.35 && firstBounds[2]>=-71.349);
    await map.focus();
    for(let i=0;i<9;i++) await map.press("ArrowRight");
    await page.waitForFunction(()=>window.parcelRequests.filter(({query})=>query.mode==="viewport").length>=2);
    assert.ok(await page.evaluate(()=>window.parcelRequests.filter(({query})=>query.mode==="viewport").some(({query})=>query.bounds[0]>window.parcelRequests[0].query.bounds[0])));
    await section.getByRole("button",{name:"Back to properties",exact:true}).click();
    await chosen.waitFor();
    assert.equal(await cardButtons.count(),24);
    await nav.getByText("Page 2",{exact:true}).waitFor();
    assert.equal(await chosen.evaluate(button=>button.closest("[class*='overflow-y-auto']").scrollTop),scroll);
    assert.ok(await chosen.evaluate(button=>button===document.activeElement));
    await search.fill("Main Street, Boston");
    await searchButton.click();
    await section.getByRole("heading",{name:"Properties in Boston"}).waitFor();
    await cards.getByRole("button",{name:"Show 1 Main Street on map"}).waitFor();
    assert.equal(await cardButtons.count(),2);
    assert.ok(await page.evaluate(()=>window.cardReads.some(row=>row.townId===35 && row.text==="Main Street" && row.offset===0)));
    await page.reload();
    await section.getByRole("heading",{name:"Search for a household"}).waitFor();
    assert.equal(await cards.count(),0);
    assert.equal(await page.evaluate(()=>window.cardReads),undefined);
    await search.fill("12 Example Street, Woburn");
    await searchButton.click();
    await map.waitFor();
    assert.equal(await cards.count(),0);
    assert.equal(await page.evaluate(()=>window.cardReads),undefined);
    assert.ok(await page.evaluate(()=>window.exactReads.some(row=>row.townId===347&&row.text==="12 Example Street")));
    await search.fill("10 Example Street, Woburn");
    await searchButton.click();
    await cards.waitFor();
    await cards.getByRole("button").nth(1).waitFor();
    assert.equal(await map.count(),0);
    assert.equal(await cardButtons.count(),2);
    await search.fill("Woburn");
    await searchButton.click();
    await cards.waitFor();
    await cardButtons.nth(0).getByText("Gas",{exact:true}).waitFor();
    assert.equal(await section.getByText("Checking fuel…",{exact:true}).count(),0);
    assert.equal(await page.evaluate(()=>window.separateFuelReads),undefined);
    const before = await page.evaluate(()=>window.cardReads.length);
    await page.evaluate(()=>window.returnToCrm());
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.equal(await page.evaluate(()=>window.cardReads.length),before);
    const firstPageReads = await page.evaluate(()=>window.cardReads);
    await page.evaluate(()=>window.updateWoburnFuel());
    await cardButtons.nth(0).getByText("Oil",{exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>window.cardReads.length),firstPageReads.length);
    const unknownCard = cardButtons.nth(2);
    await unknownCard.getByText("Fuel unknown",{exact:true}).waitFor();
    await unknownCard.click();
    await map.waitFor();
    await section.getByRole("button",{name:"Results",exact:true}).click();
    const details = section.getByRole("complementary",{name:"Property details and results"});
    await page.evaluate(()=>{window.previousAssessorReads=window.assessorReads??0;window.assessorResponse=new Promise(resolve=>{window.releaseAssessor=resolve;});});
    await details.locator("[data-parcel-result]").filter({hasText:"Unknown Test Street"}).click();
    const heatingFuel=details.locator("p").filter({hasText:"Heating fuel:"});
    await heatingFuel.getByText("Checking fuel…",{exact:true}).waitFor();
    await page.evaluate(()=>{window.verifiedRecord={status:"found",savedFuel:{parcel_key:"qa-2",fuel:"gas",checked_at:"2026-11-24",source_url:null},record:{url:"https://gis.vgsi.com/woburnma/Parcel.aspx?pid=100544",retrievedAt:"2026-11-24",heating:[{building:"Building 1",fuel:"Gas",type:"Hot Water"}],sections:[],media:[]}};window.releaseAssessor();});
    await heatingFuel.getByText("Gas",{exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>window.assessorReads-window.previousAssessorReads),1);
    assert.equal(await details.getByText("Fuel not checked",{exact:true}).count(),0);
    await section.getByRole("button",{name:"Back to properties",exact:true}).click();
    await unknownCard.getByText("Gas",{exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>window.cardReads.length),firstPageReads.length+1);
    assert.deepEqual(errors,[]);
    console.log("PASS stored cards, lazy geometry, live fuel, page retry and restoration at "+width+"px");
    await page.close();
  }
} finally { await browser.close(); }








