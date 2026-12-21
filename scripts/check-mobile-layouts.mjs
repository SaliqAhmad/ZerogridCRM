// Local component QA with synthetic data. No Supabase requests or CRM writes.
// Install the optional test runtime: npm install --prefix tmp/mobile-qa --no-save playwright-core
import { createServer } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { chromium } from "../tmp/mobile-qa/node_modules/playwright-core/index.mjs";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve, basename } from "node:path";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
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
    ...(index === 0 ? { owner: "QA Recorded Owner", mailingAddress: "22 Test Lane" } : {}),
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
      return `import React,{useEffect} from 'react'; import 'mapbox-gl/dist/mapbox-gl.css'; export default function MapFixture(props){useEffect(()=>{props.onViewport([-71.36,42.59,-71.34,42.61],16);window.qaPanExplorer=()=>props.onViewport([-71.35,42.59,-71.33,42.61],16)},[props.onViewport,props.focusRequest]);window.qaPickExplorerHome=(index=0)=>props.onPoint(-71.349+index*0.002,42.60,"footprint-"+index); return React.createElement('div',{'data-testid':'explorer-map',onDragStart:props.onUserMove,'data-route':props.fieldRoute?.coordinates.length,'data-visible':props.collection.features.map(f=>f.properties.address).join('|'),'data-colors':JSON.stringify(props.parcelColors||{}),'data-filter-bounds':JSON.stringify(props.filterBounds),'data-focus-request':props.focusRequest,'data-focus-key':props.focus?.properties.key,className:'property-map-canvas relative',style:{height:'100%'}},React.createElement('div',{className:'mapboxgl-ctrl-bottom-left'},React.createElement('a',{className:'mapboxgl-ctrl-logo',href:'#mapbox-credits','aria-label':'Mapbox logo'})),React.createElement('div',{className:'mapboxgl-ctrl-bottom-right'},React.createElement('div',{className:'mapboxgl-ctrl mapboxgl-ctrl-attrib mapboxgl-compact'},React.createElement('button',{className:'mapboxgl-ctrl-attrib-button','aria-label':'Toggle attribution'}))));}`;
    if (id === "\0qa-start") return "export const useServerFn = fn => fn;";
    if (id === "\0qa-router")
      return `import React from 'react'; export const Link=({to,search,params,state,preload,...props})=>React.createElement('a',{...props,href:to+(search?'?'+new URLSearchParams(search):'')});export const createFileRoute=()=>options=>({...options,useSearch:()=>({view:new URLSearchParams(location.search).get('view')??(location.search.includes('mode=inquiries')?'inquiries':undefined)})});export const useNavigate=()=>()=>{};export const useRouter=()=>({});export const useLocation=()=>({state:{}});export const useRouterState=({select})=>select({location:{pathname:'/leads'}});`;
    if (id === "\0qa-supabase")
      return `const channel={on(){return this},subscribe(){return this}};export const supabase={from(){return {select(){return this},eq(){return this},abortSignal(){return this},single:async()=>({data:{image_jpeg:window.qaSupport.image}})}},channel:()=>channel,removeChannel(){},auth:{signOut:async()=>{},refreshSession:async()=>{window.refreshCount=(window.refreshCount??0)+1;return {data:{session:{}},error:null}}},storage:{from:()=>({getPublicUrl:()=>({data:{publicUrl:''}})})}};`;
    if (id.startsWith("\0qa-functions:")) {
      const file = resolve("src/lib", basename(id) + ".ts");
      const names = [
        ...readFileSync(file, "utf8").matchAll(/export (?:const|async function|function) (\w+)/g),
      ].map((m) => m[1]);
      return (
        `const values=${JSON.stringify(values)};` +
        names
          .map((n) => {
            if (n === "NOTIFICATION_PAGE_SIZE") return "export const NOTIFICATION_PAGE_SIZE=30;";
            if (n === "listWorkspaceNotifications")
              return `export const listWorkspaceNotifications=async({data})=>{
                if(!location.search.includes('notifications-fixture')) return values.listWorkspaceNotifications;
                const when="2026-12-18T16:36:00Z";
                const rows=Array.from({length:32},(_,i)=>({kind:i%2===0?"mention":"task",target_id:"sample-"+i,occurred_at:when,read_at:(window.qaNotificationsRead||i>1)?when:null,title:i%2===0?"Chat mention":"Follow up with homeowner",detail:i%2===0?"General":"Confirm site visit",lead_id:null,room_id:null}));
                const filtered=data.unreadOnly?rows.filter(r=>!r.read_at):rows;
                return {notifications:filtered.slice((data.page-1)*30,data.page*30),unread:rows.filter(r=>!r.read_at).length,total:filtered.length,through:when,unavailable:false};
              };`;
            if (n === "markWorkspaceNotificationsRead")
              return "export const markWorkspaceNotificationsRead=async()=>{window.qaNotificationsRead=true;return {ok:true};};";
            if (n === "previewStreetAssignment")
              return `export const ${n}=async({data,signal})=>{ window.qaStreetRequest=data; if(data.objectId && !window.qaPreviewReady) { window.qaPreviewSignal=signal; await new Promise((_,reject)=>{window.qaTimeoutPreview=()=>reject(new Error('The operation was aborted due to timeout')); signal.addEventListener('abort',()=>reject(signal.reason),{once:true});}); } return values.previewStreetAssignment; };`;
            if (n === "assignStreetHouseholds")
              return `export const ${n}=async({data})=>{ window.qaStreetRequest=data; if(data.objectId && !window.qaSaveAttempt) { window.qaSaveAttempt=true; await new Promise((_,reject)=>{window.qaRejectSave=()=>reject(new Error('Street assignment was not saved'));}); } return values.assignStreetHouseholds; };`;
            if (n === "assignSalesHouseholds")
              return "export const assignSalesHouseholds=async({data})=>{ window.qaAssignment=data; return {ok:true}; };";
            if (n === "getPropertyAssignments")
              return "export const getPropertyAssignments=async()=>window.qaHouseOwnerFixture ? [{id:'qa-details',property_unit:'single',is_prelead:true,status:'new',assigned_to:'qa-rep',owner:{name:'QA Sales Rep',avatarPath:null}}] : window.qaAssignment ? [{id:'qa-household',property_unit:'single',is_prelead:true,status:'new',assigned_to:window.qaAssignment.owners[0],owner:{name:'Salesperson '+window.qaAssignment.owners[0],avatarPath:null}}] : [];";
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
              return 'export const getHouseholdPropertyDetails=async()=>{if(window.qaHoldDetails) await new Promise(resolve=>window.qaReleaseDetails=resolve); return {lead:{name:"Sample contact",is_prelead:true,status:"new"},parcel:values.queryParcels.collection.features[0]};};';
            if (n === "listSalesHouseholds")
              return `export const listSalesHouseholds=async({data})=>{
                (window.qaHouseholdReads??=[]).push(data.search);
                if(new URLSearchParams(location.search).has('householdsQA')) {
                  const sales=location.search.includes('mode=preleads-sales');
                  const own=sales?'33333333-3333-4333-8333-333333333333':'qa-user';
                  const common={is_prelead:true,status:'new',created_at:'2026-12-19T17:00:00Z',owner:{name:'Alex Rivers'}};
                  const rows=[
                    {...common,id:'house-a',name:'4 Otis St',address:'4 OTIS ST',outreach_status:'not_contacted',assigned_to:sales?own:'assigned-rep',property_key:'qa-0'},
                    {...common,id:'house-b',name:'Marion Test with an unusually long household name',address:'18 Cedar Street Court',outreach_status:'contacted',assigned_to:own,property_key:'qa-1',notes:'Call after 4 PM.'},
                    ...(!sales ? [{...common,id:'house-c',name:'16 Miller St',address:'16 MILLER ST',outreach_status:'not_contacted',assigned_to:null,property_key:'qa-2'}] : [])
                  ].filter(row=>(!data.search || row.address.toLowerCase().includes(data.search.toLowerCase())) && (!data.status || row.outreach_status===data.status) && (!data.owner || (data.owner==='unassigned'? !row.assigned_to:row.assigned_to===data.owner)));
                  return {rows,total:rows.length};
                }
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
            if (n === "writeSupport")
              return "export const writeSupport=async({data})=>{window.qaSupport=data;return {id:'thread'}}";
            if (n === "readSupport")
              return "export const readSupport=async()=>({threads:[{id:'thread',subject:'Help',requester_id:'qa-user'}],agentIds:[],people:{},messages:window.qaSupport?[{id:1,sender_id:'qa-user',body:'Image attached',has_image:true,created_at:new Date().toISOString()}]:[]})";
            if (n === "updateTask")
              return "export const updateTask=async({data})=>{window.qaTask=data;return {ok:true}}";
            if (n === "createTask")
              return "export const createTask=async({data})=>{window.qaTask=data;return {ok:true}}";
            if (n === "listTaskTargets")
              return "export const listTaskTargets=async()=>[{id:'lead1',name:'Sample project'}]";
            if (n === "getSessionSummary")
              return "export const getSessionSummary=async()=>{ const fault=await window.sessionFault?.(); if(fault)return fault; const session=values.getSessionSummary; if(location.search.includes('superAdmin=true')) return {...session,memberships:session.memberships.map(m=>({...m,custom_role:'super_admin'}))}; if(location.search.includes('householdsQA=readonly')) return {...session,memberships:session.memberships.map(m=>({...m,role:'member',permissions:['inbox.view','leads.view']}))}; if(location.search.includes('householdsQA=sales')) return {...session,userId:'33333333-3333-4333-8333-333333333333',memberships:session.memberships.map(m=>({...m,role:'sales',permissions:['inbox.view','leads.view','leads.edit']}))}; return /mode=(new-lead|explorer-sales|preleads-sales)/.test(location.search)?{...session,userId:'33333333-3333-4333-8333-333333333333',memberships:session.memberships.map(m=>({...m,role:'sales'}))}:session; };";
            if (n === "filterMapPropertyAssignments")
              return "export const filterMapPropertyAssignments=async({data})=>{ window.qaCrmFilter=data;const assignments={'qa-0':['A','prelead'],'qa-1':['B','lead']};const owner=data.owner==='mine'?'A':data.owner;return {keys:data.keys.filter(k=>{const row=assignments[k];return row?(owner==='all'||owner===row[0])&&(data.stage==='all'||data.stage===row[1]):owner==='unassigned'&&data.stage==='all';})}; };";
            if (n === "listSalesLocations")
              return "export const listSalesLocations=async()=>window.qaLocationsOffline?{unavailable:false,locations:[]}:values.listSalesLocations;";
            if (n === "getSalesPerformance")
              return `export const getSalesPerformance=async({data})=>{
                const mode=new URLSearchParams(location.search).get('performanceQA');
                if(!mode) return {rows:[],total:0,canViewTeam:true,trainingUnavailable:false};
                if(mode==='error') throw new Error('Could not load sales performance.');
                const courseId='masssave-2026-residential-rebates';
                const all=Array.from({length: mode==='large'?28:3},(_,i)=>{
                  const name=['Avery Chen','Jordan Lee','Sam Rivera'][i]??('Sales Rep '+String(i+1).padStart(2,'0'));
                  return {user_id:'qa-perf-'+i,profile:{name,avatarPath:null},
                    assigned:i===0?17:4,contacted:i===0?6:1,visited:3,hits:2,followups:i===0?2:0,interested:1,converted:i===0?2:0,
                    timing:i===0?{contacted:5400,follow_up:86400,conversion:172800}:i===1?{}:null,
                    training:i<2?{totalCourses:2,certifiedCourses:i===0?1:0,totalAttempts:i===0?1:0,totalPasses:i===0?1:0,recentAttempts:[],
                      courses:{[courseId]:{courseId,modulesCompleted:i===0?5:2,modulesTotal:5,reviewRequired:false,attemptsCount:i===0?1:0,passesCount:i===0?1:0,bestScorePercent:i===0?90:null,latestScorePercent:i===0?90:null,lastSubmittedAt:null,passed:i===0}}}:null
                  };
                });
                const source=mode==='personal'?all.slice(0,1):mode==='empty'?[]:all;
                const matching=source.filter(row=>row.profile.name.toLowerCase().includes(data.search.toLowerCase()));
                return {rows:matching.slice((data.page-1)*data.size,data.page*data.size),total:matching.length,canViewTeam:mode!=='personal',trainingUnavailable:mode==='training-unavailable'};
              };`;
            if (n === "listAssignedMapProperties")
              return "export const listAssignedMapProperties=async({data})=>{window.qaAssignmentRequest=data;const gas=values.queryParcels.collection.features[0];const remote={...gas,properties:{...gas.properties,key:'qa-remote',footprint:'remote',objectId:44,address:'Remote Test Property'},geometry:{...gas.geometry,coordinates:gas.geometry.coordinates.map(r=>r.map(([x,y])=>[x-1,y]))}};return data.stage==='lead'?{parcels:[],records:[],geometryUnavailable:false}:{parcels:[gas,remote],records:[{id:'remote',name:'Remote assignment',address:'Remote Test Property',directKey:'qa-remote',outcome:'not_contacted',isPrelead:true,followupDue:true,parcelKeys:['qa-remote']},{id:'gas',name:'Local assignment',address:'Gas Test Street',directKey:'qa-0',observedUpdate:window.qaObservedUpdate??=new Date(Date.now()+60000).toISOString(),outcome:'contacted',isPrelead:true,followupDue:false,parcelKeys:['qa-0']},{id:'unmapped',name:'Unmapped assignment',isPrelead:true,followupDue:false,parcelKeys:[]}],geometryUnavailable:false};};";
            if (n === "getCompactMunicipalities")
              return `export const getCompactMunicipalities=async()=>{window.qaDirectoryReads=(window.qaDirectoryReads||0)+1;if(window.qaMapFails)throw new Error('QA directory failure');return ${JSON.stringify(gzipSync("[]").toString("base64"))}};`;
            if (n === "getNearbyParcels")
              return "import {packViewport} from '@/lib/parcel-viewport';export const getNearbyParcels=async()=>{window.qaNearbyReads=(window.qaNearbyReads||0)+1;if(location.search.includes('hold=true')) await new Promise(resolve=>(window.pendingAreas??=[]).push(resolve));return packViewport(values.queryParcels)};";
            if (n === "queryParcels")
              return "export const queryParcels=async({data})=>data.query.mode==='point'?{...values.queryParcels,collection:{...values.queryParcels.collection,features:values.queryParcels.collection.features.filter((f,i)=>i===(data.query.longitude>-71.348?1:0))}}:data.query.mode==='search'?{...values.queryParcels,scope:{kind:'street',label:'QA Street, Chelmsford',footprints:values.queryParcels.collection.features.map(f=>f.properties.footprint)}}:values.queryParcels;";
            if (n === "suggestParcelAddresses")
              return "export const suggestParcelAddresses=async({data})=>data.search.text.toLowerCase()==='lowell'?[{text:'Lowell, MA',magicKey:'town:160',kind:'town'},{text:'22 Lowell St, Lowell',magicKey:'qa-address'}]:[];";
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
import {EditTaskDialog,CreateTaskDialogContent} from '@/components/app/tasks-ui';
import SupportInbox from '@/components/app/support-inbox';
import {inboxView} from '@/lib/support-navigation';
function SupportFixture(){const [view,set]=React.useState({...inboxView,creating:true});return <div className="flex flex-col h-[70dvh]"><SupportInbox open userId="qa-user" orgId="qa-org" view={view} updateView={changes=>set(v=>({...v,...changes}))}/></div>}
import {NewLeadDialog} from '@/components/app/leads-ui';
const mode=new URLSearchParams(location.search).get('mode');
function ContextProbe(){useWorkspace();window.__crmContextRenders=(window.__crmContextRenders||0)+1;return null;}
function PropertyActions(){const [basket,setBasket]=React.useState([]);return <AssignExplorerHousehold property={{key:"qa-parcel",objectId:1,address:"10 Pilot Street",street:"PILOT ST",town:"CHELMSFORD",townId:56,footprint:"qa-footprint",category:"residential",units:1,useDescription:"Single Family"}} basket={basket} setBasket={setBasket}/>;}
const client=new QueryClient();window.qaClient=client;
window.refreshSessionSummary=()=>client.refetchQueries({queryKey:["session-summary"]});
function App(){return <QueryClientProvider client={client}><WorkspaceShell><ContextProbe/>{mode==='support'?<SupportFixture/>:mode==='task-edit'?<EditTaskDialog orgId="qa-org" task={{id:'task1',title:"Older task",status:'open',assignee_ids:['qa-user']}} onClose={()=>{}} onReturnFocus={()=>{}}/>:mode==='task'?<Dialog defaultOpen><CreateTaskDialogContent orgId="qa-org" fixedLeadId={location.search.includes("fixed")?"lead1":undefined}/></Dialog>:mode==='new-lead'?<NewLeadDialog orgId="qa-org"/>:(mode==='inquiries'||mode?.startsWith('preleads'))?<InboxRoute.component/>:mode?.startsWith('explorer')?<div className="flex flex-col" style={{height:"calc(100dvh - 80px)"}}><SalesMapGate><PropertyExplorer/></SalesMapGate></div>:mode==='chat'?<ChatWorkspace orgId="qa-org" userId="qa-user" initialRoom="qa-general-room"/>:<>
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
  server: {
    hmr: false,
    host: "127.0.0.1",
    port: 5187,
    strictPort: true,
    fs: { allow: [resolve(".")] },
  },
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
  const touch = await page.context().newCDPSession(page);
  async function swipeHandle(label, distance = 145) {
    const handle = page.getByRole("button", { name: label, exact: true });
    await handle.waitFor();
    await handle.evaluate((el) =>
      Promise.all(
        el
          .closest("[data-map-sheet]")
          .getAnimations()
          .map((animation) => animation.finished.catch(() => {})),
      ),
    );
    const box = await handle.boundingBox();
    assert(box, "Swipe handle must be visible");
    const x = Math.round(box.x + box.width / 2);
    const y = Math.round(box.y + box.height / 2);
    await page.evaluate(() => {
      window.qaTouchLog = [];
      window.qaLogTouch = (e) =>
        window.qaTouchLog.push([
          e.type,
          e.clientY,
          e.target.closest("button")?.getAttribute("aria-label"),
          e.isPrimary,
          e.button,
        ]);
      for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel", "click"])
        document.addEventListener(type, window.qaLogTouch, true);
    });
    try {
      await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      for (let step = 1; step <= 6; step++)
        await touch.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [
            {
              x,
              y: Math.min(page.viewportSize().height - 2, y + Math.round((distance * step) / 6)),
            },
          ],
        });
    } finally {
      await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    }
    return page.evaluate(() => {
      for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel", "click"])
        document.removeEventListener(type, window.qaLogTouch, true);
      return window.qaTouchLog;
    });
  }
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
  if (process.env.CRM_QA_NOTIFICATIONS_ONLY) {
    for (const [width, height] of [
      [320, 568],
      [390, 844],
      [1440, 900],
    ]) {
      await page.setViewportSize({ width, height });
      await page.goto("http://127.0.0.1:5187/?mode=preleads&view=properties&notifications-fixture");
      await page.getByTestId("explorer-map").waitFor();
      const trigger = page.getByRole("button", { name: /^Notifications(?:,|$)/ });
      await trigger.click();
      const popup = page.getByRole("dialog", { name: "Notifications" });
      const close = popup.getByRole("button", { name: "Close notifications" });
      const mark = popup.getByRole("button", { name: "Mark all read" });
      const filters = popup.getByRole("group", { name: "Filter notifications" });
      const unread = filters.getByRole("button", { name: "Unread", exact: true });
      const all = filters.getByRole("button", { name: "All", exact: true });
      await popup
        .getByRole("button", { name: /Chat mention/ })
        .first()
        .waitFor();
      await popup.evaluate((el) =>
        Promise.all(el.getAnimations().map((a) => a.finished.catch(() => {}))),
      );
      const rect = await popup.boundingBox();
      assert(rect.y >= 0 && rect.y + rect.height <= height + 1);
      assert.equal(await popup.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), true);
      assert.equal(await close.isVisible(), width < 640);
      if (width < 640) {
        assert(
          Math.abs(rect.x - 12) <= 2 && Math.abs(width - rect.x - rect.width - 12) <= 2,
          JSON.stringify(rect),
        );
        assert((await close.boundingBox()).height >= 44);
        assert((await unread.boundingBox()).height >= 44);
        const first = popup.getByRole("button", { name: /Chat mention/ }).first();
        const row = await first.boundingBox();
        const title = await first.getByText("Chat mention", { exact: false }).last().boundingBox();
        const detail = await first.getByText("General", { exact: true }).boundingBox();
        const date = await first.locator("time").boundingBox();
        assert(row.height >= 44 && row.height <= 56, JSON.stringify(row));
        assert(title.y < detail.y && Math.abs(date.y - detail.y) <= 2);
        assert(date.x > detail.x && detail.x + detail.width <= date.x);
        assert(
          await first
            .locator("time")
            .evaluate((time) => getComputedStyle(time).whiteSpace === "nowrap"),
        );
        assert(await popup.getByRole("list").evaluate((el) => el.scrollHeight > el.clientHeight));
        await page.screenshot({
          path: resolve(root, `notifications-${width}.png`),
          animations: "disabled",
        });
      } else {
        assert(Math.abs(rect.width - 400) <= 1);
      }
      await popup.getByRole("button", { name: "Next", exact: true }).click();
      await popup.getByText("Page 2 of 2", { exact: true }).waitFor();
      await unread.click();
      assert.equal(await unread.getAttribute("aria-pressed"), "true");
      const rows = popup.getByRole("listitem");
      await popup.getByRole("button", { name: /Chat mention.*unread/ }).waitFor();
      assert.equal(await rows.count(), 2);
      await mark.click();
      await popup.getByText("No unread notifications.", { exact: true }).waitFor();
      if (width < 640) assert.equal(await mark.count(), 0);
      else assert(await mark.isDisabled());
      await all.click();
      await popup
        .getByRole("button", { name: /Chat mention/ })
        .first()
        .waitFor();
      if (width < 640) await close.click();
      else await page.keyboard.press("Escape");
      await popup.waitFor({ state: "hidden" });
      await trigger.and(page.locator(":focus")).waitFor();
      console.log("PASS notifications, filters, read-state, paging and dismiss", width);
    }
    assert.deepEqual(errors, []);
  }
  if (process.env.CRM_QA_SUPPORT_ONLY) {
    for (const width of [360, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto("http://127.0.0.1:5187/?mode=support");
      await page.getByPlaceholder("Summarize the issue").fill("Help");
      const photo = { name: "photo.png", mimeType: "image/png", buffer: await page.screenshot() };
      const input = page.locator("main input[type=file]").first();
      await input.setInputFiles(photo);
      await page.getByRole("button", { name: "Remove image" }).click();
      const send = page.getByRole("button", { name: "Send request" });
      assert(await send.isDisabled());
      await input.setInputFiles(photo);
      await send.click();
      await page.getByRole("button", { name: "View image" }).click();
      await page.waitForFunction(
        () => document.querySelector('img[alt="Support attachment"]')?.naturalWidth > 0,
      );
      await page.keyboard.press("Escape");
      await input.setInputFiles(photo);
      await page.getByLabel("Support message").fill("Another screenshot");
      await page.getByRole("button", { name: "Send reply" }).click();
      await page.waitForFunction(
        () => window.qaSupport?.action === "reply" && window.qaSupport.image.startsWith("/9j/"),
      );
      console.log("PASS support attachments", width);
    }
    assert.deepEqual(errors, []);
  }
  if (process.env.CRM_QA_TASK_ONLY) {
    for (const [width, height] of [
      [320, 568],
      [390, 844],
      [1440, 900],
    ]) {
      await page.setViewportSize({ width, height });
      await page.goto("http://127.0.0.1:5187/?mode=task" + (width === 320 ? "&fixed" : ""));
      const form = page.getByRole("dialog");
      await form.getByLabel("Task title").fill("Confirm installation date");
      await form.getByLabel("Description").fill("Call homeowner first.");
      const submit = form.getByRole("button", { name: "Create task" });
      if (width === 390) {
        await form.getByRole("button", { name: "Lead or project" }).click();
        assert(await submit.isDisabled());
        await form.getByRole("button", { name: "Sample project" }).click();
      }
      await form.evaluate((el) =>
        Promise.all(el.getAnimations().map((animation) => animation.finished)),
      );
      assert(await submit.evaluate((el) => el.classList.contains("rounded-md")));
      assert(
        await form.evaluate(
          (el) =>
            el.scrollWidth <= el.clientWidth + 1 &&
            el.getBoundingClientRect().bottom <= innerHeight + 1,
        ),
      );
      assert(await submit.evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight + 1));
      await page.screenshot({ path: resolve(root, "task-" + width + ".png") });
      await submit.click();
      await page.waitForFunction(() => window.qaTask);
      const data = await page.evaluate(() => window.qaTask);
      assert.equal(data.task.description, "Call homeowner first.");
      assert.equal(data.leadId, width === 1440 ? null : "lead1");
      await page.goto("http://127.0.0.1:5187/?mode=task-edit");
      const notes = form.getByLabel("Description");
      assert.equal(await notes.inputValue(), "");
      assert.match(await notes.getAttribute("placeholder"), /^Example/);
      await notes.fill("New notes for older task");
      await form.getByRole("button", { name: "Save", exact: true }).click();
      await page.waitForFunction(
        () => window.qaTask?.task.description === "New notes for older task",
      );
      console.log("PASS task form", width);
    }
    assert.deepEqual(errors, []);
  }
  const newLeadOnly = Boolean(
    process.env.CRM_QA_PERFORMANCE_ONLY ||
    process.env.CRM_QA_HOUSEHOLDS_ONLY ||
    process.env.CRM_QA_NEW_LEAD_ONLY ||
    process.env.CRM_QA_NOTIFICATIONS_ONLY ||
    process.env.CRM_QA_TASK_ONLY ||
    process.env.CRM_QA_SUPPORT_ONLY,
  );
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
    if (width < 640) {
      const colors = page.getByRole("group", { name: "Map colors", exact: true });
      assert(await colors.getByRole("button", { name: "Default", exact: true }).isDisabled());
      assert.equal(
        await colors
          .getByRole("button", { name: "Heating fuel", exact: true })
          .getAttribute("aria-pressed"),
        "true",
      );
    } else {
      const colors = page.locator("[data-map-legend] select");
      assert.equal(await colors.isDisabled(), true);
      assert.equal(await colors.inputValue(), "fuel");
    }
    await legend.click();
    assert.equal(await map.getAttribute("data-visible"), "Gas Test Street");
    assert.equal(await map.getAttribute("data-filter-bounds"), gasBounds);
    await resultsToggle.click();
    await page.getByRole("button", { name: "Filters (1)" }).click();
    await openFuels();
    await page.getByRole("checkbox", { name: "Gas", exact: true }).uncheck();
    if (width < 640) await page.getByRole("button", { name: "More fuel options" }).click();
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
    await page.getByRole("switch", { name: "Live sales tracking" }).click();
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
      if (width < 640) {
        await swipeHandle("Dismiss property details and results");
        await panel.waitFor({ state: "hidden" });
      }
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
      if (width < 640) {
        await swipeHandle("Dismiss household navigation", 145);
        await sheet.getByRole("button", { name: "Open household navigation" }).waitFor();
        await sheet.getByRole("combobox").waitFor({ state: "hidden" });
        await sheet.getByRole("button", { name: "Open household navigation" }).click();
        assert.equal(await sheet.getByRole("combobox").inputValue(), "gas");
      }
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
      if (width < 640) {
        await swipeHandle("Dismiss property details and results");
        await panel.waitFor({ state: "hidden" });
      }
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
  if (process.env.CRM_QA_PERFORMANCE_ONLY) {
    const base = "http://127.0.0.1:5187/?mode=preleads&view=performance&performanceQA=";
    for (const [width, mode] of [
      [320, "small"],
      [390, "large"],
      [390, "training-unavailable"],
      [390, "empty"],
      [390, "error"],
      [1440, "small"],
    ]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(base + mode + (mode === "large" ? "&superAdmin=true" : ""));
      if (mode === "error") {
        await page.getByRole("alert").getByText("Could not load sales performance.").waitFor();
        assert(await page.getByRole("button", { name: "Try again" }).isVisible());
        continue;
      }
      const mobile = page.locator("[data-mobile-performance]");
      if (width === 1440) {
        await page.getByRole("table").first().waitFor();
        assert(!(await mobile.isVisible()));
        assert(await page.getByRole("searchbox", { name: "Search salespeople" }).isVisible());
        assert(
          await page.getByRole("columnheader", { name: "Avg. to lead", exact: true }).isVisible(),
        );
        assert(
          await page.getByRole("heading", { name: "Sales training & certifications" }).isVisible(),
        );
        console.log("PASS Performance desktop retains the two tables");
        continue;
      }
      await mobile.getByRole("heading", { name: "Household outreach" }).waitFor();
      const overview = mobile.getByRole("region", { name: "Outreach overview" });
      const team = mobile.getByRole("region", { name: "Salespeople", exact: true });
      assert(
        await page
          .locator("#workspace-content")
          .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      );
      if (mode === "empty") {
        assert(await mobile.getByText("No salespeople have joined yet.").isVisible());
        continue;
      }
      const avery = team.getByRole("button", { name: "Outreach for Avery Chen" });
      await avery.waitFor();
      const roster = team.locator("[data-outreach-roster]");
      assert.equal(await roster.locator("[data-outreach-column]").count(), 4);
      assert(
        await roster
          .locator("[data-outreach-column]")
          .evaluateAll((labels) =>
            labels.every((label) => label.scrollWidth <= label.clientWidth + 1),
          ),
      );
      const rowBox = await avery.boundingBox();
      assert(rowBox.height >= 44 && rowBox.height < 70, JSON.stringify(rowBox));
      for (const key of ["assigned", "followups", "interested", "converted"]) {
        const header = await roster.locator('[data-outreach-column="' + key + '"]').boundingBox();
        const value = await avery.locator('[data-outreach-value="' + key + '"]').boundingBox();
        assert(Math.abs(header.x + header.width / 2 - value.x - value.width / 2) < 1.5);
      }
      assert.equal(await avery.getAttribute("aria-expanded"), "false");
      assert(!(await team.getByRole("heading", { name: "Average time per status" }).isVisible()));
      assert.equal(
        await team.getByRole("button", { name: "Find a salesperson" }).isVisible(),
        mode === "large",
      );
      await avery.click();
      assert.equal(await avery.getAttribute("aria-expanded"), "true");
      assert(await team.getByRole("heading", { name: "Average time per status" }).isVisible());
      assert(await team.getByText("1h 30m", { exact: true }).isVisible());
      assert(await team.getByRole("link", { name: "View assigned households" }).isVisible());
      await team.getByRole("button", { name: "Outreach for Jordan Lee" }).click();
      assert.equal(await avery.getAttribute("aria-expanded"), "false");
      assert(await team.getByText("No completed status intervals yet.").isVisible());
      await mobile.getByRole("button", { name: "Training", exact: true }).click();
      if (mode === "training-unavailable") {
        assert(
          await mobile.getByText("Training results are unavailable in this workspace.").isVisible(),
        );
        continue;
      }
      const training = mobile.getByRole("button", { name: "Training for Avery Chen" });
      assert(await training.getByText("1 of 2 courses certified").isVisible());
      assert(await mobile.getByText("2 of 5 modules complete").isVisible());
      await training.click();
      const inspect = page.getByRole("dialog", { name: "Avery Chen" });
      await inspect.getByText("Passed (90%)").waitFor();
      await page.keyboard.press("Escape");
      await inspect.waitFor({ state: "hidden" });
      await mobile.getByRole("button", { name: "Outreach", exact: true }).click();
      if (mode === "large") {
        assert(await overview.getByText("Totals for this page").isVisible());
        const pager = mobile.getByRole("navigation", { name: "Salesperson pages" });
        await pager.getByRole("button", { name: "Next", exact: true }).click();
        await team.getByRole("button", { name: "Outreach for Sales Rep 28" }).waitFor();
        assert(await pager.getByText("Page 2 of 2").isVisible());
        assert(await pager.getByRole("button", { name: "Next", exact: true }).isDisabled());
        await team.getByRole("button", { name: "Find a salesperson" }).click();
        const search = team.getByRole("searchbox", { name: "Search salespeople" });
        await search.fill("Jordan");
        await team.getByText("1 matching salesperson", { exact: true }).waitFor();
        assert.equal(await team.getByRole("button", { name: /^Outreach for/ }).count(), 1);
        await search.fill("No matching person");
        await mobile.getByText("No salespeople match your search.").waitFor();
        await mobile.getByRole("button", { name: "Clear search" }).click();
        await avery.waitFor();
      }
      await page.screenshot({
        path: resolve(root, "performance-" + mode + "-" + width + ".png"),
        animations: "disabled",
      });
      console.log("PASS Mobile Performance scope, compact rows, timing and training", mode, width);
    }
    await page.context().grantPermissions(["geolocation"], { origin: "http://127.0.0.1:5187" });
    await page.context().setGeolocation({ longitude: -71.344, latitude: 42.6 });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(base.replace("mode=preleads", "mode=preleads-sales") + "personal");
    await page.getByRole("heading", { name: "My household outreach" }).waitFor();
    assert(!(await page.locator("[data-mobile-performance]").isVisible()));
    assert(
      !(await page
        .getByRole("navigation", { name: "Pre-Leads workspace" })
        .getByRole("link", { name: "Performance" })
        .isVisible()),
    );
    console.log("PASS Sales view does not gain team Performance access");
    assert.deepEqual(errors, []);
  }
  if (process.env.CRM_QA_HOUSEHOLDS_ONLY) {
    await page.context().grantPermissions(["geolocation"], { origin: "http://127.0.0.1:5187" });
    await page.context().setGeolocation({ longitude: -71.344, latitude: 42.6 });
    for (const [width, mode] of [
      [320, "admin"],
      [390, "super"],
      [320, "sales"],
      [390, "sales"],
      [390, "readonly"],
      [1440, "admin"],
    ]) {
      await page.setViewportSize({ width, height: 820 });
      const url =
        "http://127.0.0.1:5187/?mode=" +
        (mode === "sales" ? "preleads-sales" : "preleads") +
        "&view=assigned&householdsQA=" +
        mode +
        (mode === "super" ? "&superAdmin=true" : "");
      await page.goto(url);
      const table = page.locator(".household-list-table");
      const first = table.locator("tbody tr").first();
      await first.getByText("4 Otis St", { exact: true }).waitFor();
      const own = table.locator("tbody tr").nth(1);
      const details = first.locator(".household-name-action");
      const canManage = mode === "admin" || mode === "super";
      const filterOwner = page.getByRole("button", { name: "Filter by owner" });
      assert.equal(await filterOwner.isVisible(), canManage);
      if (width < 640) {
        const ownerAvatar = first.getByRole("button", { name: "Owner, Alex Rivers. View names" });
        assert.equal(await ownerAvatar.isVisible(), mode !== "sales");
        assert(!(await table.getByText("Assigned to", { exact: true }).isVisible()));
        if (canManage) {
          const ownerBox = await ownerAvatar.boundingBox();
          assert(ownerBox.width >= 44 && ownerBox.height >= 44);
          await ownerAvatar.click();
          const ownerPopover = page.getByRole("dialog", { name: "Owner", exact: true });
          await ownerPopover
            .getByText("Alex Rivers", { exact: true })
            .filter({ visible: true })
            .waitFor();
          const compact = await ownerPopover.evaluate((el) => ({
            text: el.innerText.trim(),
            width: el.offsetWidth,
            height: el.offsetHeight,
            hasList: Array.from(el.querySelectorAll("ul")).some((list) => list.offsetHeight > 0),
          }));
          assert.equal(compact.text, "Alex Rivers");
          assert.equal(await ownerPopover.getAttribute("data-side"), "left");
          const bubble = await ownerPopover.boundingBox();
          const actions = await first.locator(".household-actions").boundingBox();
          assert(bubble.y + bubble.height <= actions.y + 1);
          assert(
            !compact.hasList && compact.width <= 192 && compact.height <= 36,
            JSON.stringify(compact),
          );
          if (width === 390) {
            await page.screenshot({
              path: resolve(root, "households-assignee-name-390.png"),
              animations: "disabled",
            });
          }
          await page.keyboard.press("Escape");
          await ownerPopover.waitFor({ state: "hidden" });
          assert(await table.getByText("Unassigned", { exact: true }).isVisible());
        }
        const moreList = page.getByRole("button", { name: "More household list actions" });
        const filterStatus = page.getByRole("button", { name: "Filter by status" });
        const statusBox = await filterStatus.boundingBox();
        const moreBox = await moreList.boundingBox();
        assert(statusBox.height >= 44 && moreBox.height >= 44);
        assert(Math.abs(statusBox.y - moreBox.y) < 2 && statusBox.x < moreBox.x);
        if (canManage) {
          const assigneeBox = await filterOwner.boundingBox();
          assert(Math.abs(assigneeBox.y - statusBox.y) < 2 && assigneeBox.x < moreBox.x);
        }
        await moreList.click();
        const listMenu = page.getByRole("menu");
        await listMenu.getByText("List actions", { exact: true }).waitFor();
        assert(
          await listMenu.getByRole("menuitem", { name: "Export CSV", exact: true }).isVisible(),
        );
        assert.equal(
          await listMenu.getByRole("menuitem", { name: "Import CSV", exact: true }).isVisible(),
          canManage,
        );
        assert.equal(
          await listMenu.getByRole("menuitem", { name: "Archive", exact: true }).isVisible(),
          canManage,
        );
        await page.keyboard.press("Escape");
        await listMenu.waitFor({ state: "hidden" });
        assert(!(await page.getByRole("button", { name: "Clear filters" }).isVisible()));

        assert.equal(await first.getByText("Details", { exact: true }).count(), 2);
        assert(await details.getByText("Details", { exact: true }).isVisible());
        assert.equal(
          await first.getByText("4 OTIS ST", { exact: true }).filter({ visible: true }).count(),
          0,
        );
        assert.equal(await first.locator("button:visible .lucide-eye").count(), 0);
        assert(!(await page.getByRole("button", { name: "Previous", exact: true }).isVisible()));
        assert(await page.locator(".household-list-count").isVisible());
        assert((await details.boundingBox()).height >= 44);
        assert(
          await page
            .locator("#workspace-content")
            .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        );
        assert(
          await own
            .getByText("18 Cedar Street Court", { exact: true })
            .filter({ visible: true })
            .isVisible(),
        );
        if (mode === "sales" || canManage) {
          assert(
            await own
              .getByRole("link", { name: "Start tracking to 18 Cedar Street Court" })
              .isVisible(),
          );
          assert(await first.getByRole("button", { name: "Log contact" }).isVisible());
          await first.getByRole("button", { name: "Log contact" }).click();
          const dialog = page.getByRole("dialog", { name: "Log contact" });
          await dialog.waitFor();
          await page.keyboard.press("Escape");
          await dialog.waitFor({ state: "hidden" });
        } else {
          assert(!(await first.getByRole("button", { name: "Log contact" }).isVisible()));
          assert(
            !(await own
              .getByRole("link", { name: "Start tracking to 18 Cedar Street Court" })
              .isVisible()),
          );
        }
        if (canManage) {
          assert(
            !(await first.getByRole("link", { name: "Start tracking to 4 OTIS ST" }).isVisible()),
          );
          const more = first.getByRole("button", { name: "More actions for 4 Otis St" });
          await more.click();
          const menu = page.getByRole("menu");
          assert(
            await menu.getByRole("menuitem", { name: "Change assignee", exact: true }).isVisible(),
          );
          assert(await menu.getByRole("menuitem", { name: "Archive", exact: true }).isVisible());
          await menu.getByRole("menuitem", { name: "Select household", exact: true }).click();
          assert(await page.getByText("1 selected", { exact: true }).isVisible());
          await page.getByRole("button", { name: "Clear selection", exact: true }).click();
          assert(await table.getByRole("button", { name: "Assign", exact: true }).isVisible());
        } else {
          assert(
            !(await first.getByRole("button", { name: "More actions for 4 Otis St" }).isVisible()),
          );
          await own.getByRole("button", { name: /More actions/ }).click();
          const menu = page.getByRole("menu");
          assert(await menu.getByRole("menuitem", { name: "View details and notes" }).isVisible());
          assert.equal(await menu.getByRole("menuitem", { name: "Archive" }).count(), 0);
          await page.keyboard.press("Escape");
        }
        if (mode === "admin")
          await page.evaluate(() => {
            window.qaHoldDetails = true;
          });
        await details.click();
        const panel = page.getByRole("dialog");
        const handle = panel.getByRole("button", { name: "Dismiss household details" });
        await handle.waitFor();
        assert.equal(await panel.locator(".mobile-form-drag-handle").count(), 0);
        await panel.getByRole("heading", { name: "4 OTIS ST", exact: true }).waitFor();
        if (mode === "admin") {
          await panel.locator(".household-details-loading").waitFor();
          await page.waitForFunction(() => typeof window.qaReleaseDetails === "function");
          await page.evaluate(() => window.qaReleaseDetails());
        }
        await panel.getByRole("heading", { name: "Property details", exact: true }).waitFor();
        await panel
          .getByText("Recorded owner", { exact: true })
          .filter({ visible: true })
          .waitFor();
        await panel.getByText("Dec 19, 2026", { exact: true }).waitFor();
        const bounds = await panel.evaluate(async (el) => {
          await Promise.all(el.getAnimations().map((a) => a.finished.catch(() => {})));
          const rect = el.getBoundingClientRect();
          return {
            x: rect.x,
            w: rect.width,
            y: rect.y,
            bottom: rect.bottom,
            innerHeight: window.innerHeight,
          };
        });
        assert(
          bounds.x === 0 &&
            bounds.w === width &&
            bounds.y > 0 &&
            bounds.bottom === bounds.innerHeight,
          JSON.stringify(bounds),
        );
        if (mode === "sales" && width === 390) {
          await page.screenshot({
            path: resolve(root, "households-details-390.png"),
            animations: "disabled",
          });
          await swipeHandle("Dismiss household details", 145);
        } else {
          await page.keyboard.press("Escape");
        }
        await panel.waitFor({ state: "hidden" });
        await page.waitForFunction(() =>
          document.activeElement?.classList.contains("household-name-action"),
        );
        await filterStatus.click();
        const statusMenu = page.getByRole("menu");
        await statusMenu.getByText("Filter by status", { exact: true }).waitFor();
        assert(await statusMenu.getByText(/Show households by contact outcome/).isVisible());
        const allStatuses = statusMenu.getByRole("menuitemradio", {
          name: "All statuses",
          checked: true,
        });
        assert(await allStatuses.isVisible());
        assert(await allStatuses.locator(".household-filter-option-check").isVisible());
        const firstStatus = statusMenu.getByRole("menuitemradio", {
          name: "Contacted",
          exact: true,
        });
        assert((await firstStatus.evaluate((el) => el.offsetHeight)) >= 44);
        assert(
          await statusMenu.evaluate((el) => {
            const r = el.getBoundingClientRect();
            return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight + 1;
          }),
        );
        if (mode === "sales" && width === 390) {
          await page.screenshot({
            path: resolve(root, "households-status-menu-390.png"),
            animations: "disabled",
          });
        }
        await firstStatus.click();
        await table
          .locator("tbody tr")
          .first()
          .getByText("Marion Test with an unusually long household name", { exact: true })
          .waitFor();
        assert.equal(await filterStatus.getAttribute("data-filter-active"), "true");
        await filterStatus.click();
        assert(
          await statusMenu
            .getByRole("menuitemradio", { name: "Contacted", exact: true, checked: true })
            .isVisible(),
        );
        await page.keyboard.press("Escape");
        await statusMenu.waitFor({ state: "hidden" });
        if (canManage) {
          await filterOwner.click();
          const assigneeMenu = page.getByRole("menu");
          await assigneeMenu.getByText("Filter by assignee", { exact: true }).waitFor();
          assert(
            await assigneeMenu.getByText(/Show households assigned to a team member/).isVisible(),
          );
          assert(
            await assigneeMenu
              .getByRole("menuitemradio", { name: "All households", checked: true })
              .isVisible(),
          );
          assert(
            await assigneeMenu
              .getByRole("menuitemradio", { name: "Unassigned", exact: true })
              .isVisible(),
          );
          assert(await assigneeMenu.getByText("Team members", { exact: true }).isVisible());
          if (width === 320) {
            await page.screenshot({
              path: resolve(root, "households-assignee-menu-320.png"),
              animations: "disabled",
            });
          }
          await assigneeMenu
            .getByRole("menuitemradio", { name: "My assignments", exact: true })
            .click();
          assert.equal(await filterOwner.getAttribute("data-filter-active"), "true");
        }
        const clearFilters = page.getByRole("button", { name: "Clear filters" });
        await clearFilters.click();
        await first.getByText("4 Otis St", { exact: true }).waitFor();
        assert(!(await clearFilters.isVisible()));
        assert.equal(await filterStatus.getAttribute("data-filter-active"), null);
        if (canManage) assert.equal(await filterOwner.getAttribute("data-filter-active"), null);
      } else {
        assert(await table.getByRole("columnheader", { name: "Owner", exact: true }).isVisible());
        const desktopAvatar = first.getByRole("button", { name: "Owner, Alex Rivers. View names" });
        await desktopAvatar.click();
        const desktopOwnerPopover = page.getByRole("dialog", { name: "Owner", exact: true });
        await desktopOwnerPopover
          .getByRole("listitem")
          .getByText("Alex Rivers", { exact: true })
          .waitFor();
        assert(await desktopOwnerPopover.getByText("Owner", { exact: true }).isVisible());
        await page.keyboard.press("Escape");
        await desktopOwnerPopover.waitFor({ state: "hidden" });
        assert(await first.getByRole("button", { name: "Details for 4 Otis St" }).isVisible());
        assert(!(await details.getByText("Details", { exact: true }).isVisible()));
        assert(
          !(await page.getByRole("button", { name: "More household list actions" }).isVisible()),
        );
        assert(!(await page.getByRole("button", { name: "Clear filters" }).isVisible()));
        assert(await page.getByRole("button", { name: "Previous", exact: true }).isVisible());
        await filterOwner.click();
        const desktopMenu = page.getByRole("menu");
        await desktopMenu.getByText("Owner", { exact: true }).waitFor();
        assert(
          await desktopMenu
            .getByRole("menuitemradio", { name: "All owners", exact: true })
            .isVisible(),
        );
        assert(
          !(await desktopMenu.getByText(/Show households assigned to a team member/).isVisible()),
        );
        await page.keyboard.press("Escape");
        await desktopMenu.waitFor({ state: "hidden" });
      }
      await first.getByText("4 Otis St", { exact: true }).waitFor();
      await page.screenshot({
        path: resolve(root, "households-" + mode + "-" + width + ".png"),
        animations: "disabled",
      });
      console.log("PASS Households list, actions and permission scope", mode, width);
    }
    assert.deepEqual(errors, []);
  }
  for (const width of newLeadOnly || process.env.CRM_QA_EXPLORER_ONLY
    ? []
    : process.env.CRM_QA_WIDTH
      ? [Number(process.env.CRM_QA_WIDTH)]
      : [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("http://127.0.0.1:5187/?mode=inquiries");
    const workspace = page.getByRole("main");
    await workspace.getByText(/No households yet/).waitFor();
    assert.equal(await workspace.getByRole("heading", { name: "Incoming inquiries" }).count(), 0);
    assert(await workspace.evaluate((element) => element.scrollWidth <= element.clientWidth + 1));
    const mapLink = workspace.getByRole("link", { name: "Map", exact: true });
    await mapLink.hover();
    await mapLink.focus();
    const search = workspace.getByRole("textbox", { name: "Search households" });
    await search.pressSequentially("Main", { delay: 20 });
    const householdDetails =
      width < 640
        ? workspace.locator(".household-name-action").filter({ hasText: "Sample contact" })
        : workspace.getByRole("button", { name: "Details for Sample contact" });
    await householdDetails.click();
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
    await checkDrawer(crm);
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
    await page.goto(base + "&view=assigned");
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
    assert.equal(await workspace.getByRole("link", { name: "Discover Properties" }).count(), 0);
    await page.goto(base + "&superAdmin=" + (width !== 320));
    await page.getByTestId("explorer-map").waitFor();
    const checkMapControls = async () => {
      const isSales = page.url().includes("-sales");
      const checkBottomControls = async () => {
        const legendButton = page.locator('summary[aria-label="Map legend"]');
        const legendFrame = page.locator("[data-map-legend]");
        const dock = isSales
          ? page.getByRole("navigation", { name: "Assigned household navigation" })
          : page.getByRole("group", { name: "Sales tracking controls" });
        await dock.waitFor();
        const legendBox = await legendFrame.boundingBox();
        const dockBox = await dock.boundingBox();
        assert(
          legendBox &&
            dockBox &&
            Math.abs(legendBox.y - dockBox.y) <= 1 &&
            Math.abs(legendBox.height - dockBox.height) <= 1,
          JSON.stringify({ legendBox, dockBox, isSales, width }),
        );
        assert(legendBox.x + legendBox.width + 8 <= dockBox.x);
        assert((await legendButton.boundingBox()).height >= 44);
        const logo = page.getByRole("link", { name: "Mapbox logo" });
        const credits = page.getByRole("button", { name: "Toggle attribution" });
        assert(dockBox.y + dockBox.height + 4 <= (await credits.boundingBox()).y);
        assert(legendBox.y + legendBox.height + 4 <= (await logo.boundingBox()).y);
        await legendButton.click();
        const colors = legendFrame.getByRole("group", { name: "Map colors", exact: true });
        const heating = colors.getByRole("button", { name: "Heating fuel", exact: true });
        const standard = colors.getByRole("button", { name: "Default", exact: true });
        await colors.waitFor();
        await legendFrame.evaluate((el) =>
          Promise.all(el.getAnimations().map((motion) => motion.finished.catch(() => {}))),
        );
        const opened = await legendFrame.boundingBox();
        assert(
          opened.y >= 0 &&
            opened.x + opened.width <= width &&
            opened.y + opened.height + 4 <= dockBox.y,
        );
        assert(await legendFrame.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
        await heating.click();
        assert.equal(await heating.getAttribute("aria-pressed"), "true");
        await standard.click();
        const doNotKnock = legendFrame.getByRole("button", { name: /^Do Not Knock/ });
        assert.equal(await doNotKnock.isVisible(), false);
        await legendFrame.getByRole("button", { name: "Show all", exact: true }).click();
        await doNotKnock.click();
        assert.equal(await doNotKnock.getAttribute("aria-pressed"), "true");
        await legendFrame.getByRole("button", { name: "Clear highlight", exact: true }).click();
        assert.equal(await doNotKnock.getAttribute("aria-pressed"), "false");
        await legendFrame.getByRole("button", { name: "Show in view", exact: true }).click();
        assert.equal(await doNotKnock.isVisible(), false);
        const wasExpanded = Boolean(await page.locator('[data-explorer="expanded"]').count());
        await page.screenshot({
          path: resolve(
            root,
            "map-layers-" +
              width +
              (isSales ? "-sales" : "") +
              (wasExpanded ? "-expanded" : "") +
              ".png",
          ),
          animations: "disabled",
        });
        assert.equal(await legendFrame.locator(".map-sheet-handle").count(), 0);
        if (wasExpanded) await legendButton.press("Escape");
        else await legendButton.click();
        await colors.waitFor({ state: "hidden" });
        assert.equal(
          Boolean(await page.locator('[data-explorer="expanded"]').count()),
          wasExpanded,
        );
        if (!isSales) {
          const trackingSwitch = dock.getByRole("switch", { name: "Live sales tracking" });
          if ((await trackingSwitch.getAttribute("aria-checked")) === "false") {
            await dock.getByText("Team locations", { exact: true }).click();
            assert(await dock.getByText("Tracking off", { exact: true }).isVisible());
            assert.equal(await trackingSwitch.getAttribute("aria-checked"), "false");
            assert.equal(
              await dock.getByRole("button", { name: "Open live tracking", exact: true }).count(),
              0,
            );
            assert.equal(await trackingSwitch.locator(".lucide-map-pin").count(), 1);
            const touchTarget = await trackingSwitch.boundingBox();
            assert(touchTarget.height >= 44 && touchTarget.width >= 44);
            await trackingSwitch.click();
          } else {
            await dock.getByRole("button", { name: "Open live tracking" }).click();
          }
          const tracking = page.getByRole("complementary", { name: "Live sales tracking" });
          await tracking.waitFor();
          await dock.getByRole("button", { name: "Close team locations" }).waitFor();
          await tracking.getByText("Salesperson", { exact: true }).waitFor();
          assert(await tracking.getByRole("button", { name: "Center on rep" }).isVisible());
          if (width === 390 && !wasExpanded) {
            await page.screenshot({
              path: resolve(root, "map-team-locations-390.png"),
              animations: "disabled",
            });
          }
          const openCredits = await credits.boundingBox();
          const openDock = await dock.boundingBox();
          const sharing = await dock.getByText("1 live", { exact: true }).boundingBox();
          assert(
            sharing.y + sharing.height <= openDock.y + openDock.height - 2,
            JSON.stringify({ openDock, sharing }),
          );
          assert(
            openCredits.y + openCredits.height <= openDock.y + 1,
            JSON.stringify({ openCredits, openDock }),
          );
          if (width === 390 && !wasExpanded) {
            await page.evaluate(async () => {
              window.qaLocationsOffline = true;
              await window.qaClient.invalidateQueries({ queryKey: ["team-locations"] });
            });
            await dock.getByText("No one sharing", { exact: true }).waitFor();
            await tracking.getByText("Not sharing", { exact: true }).waitFor();
            assert(await tracking.getByRole("button", { name: "Center on rep" }).isDisabled());
            await page.screenshot({
              path: resolve(root, "map-team-offline-390.png"),
              animations: "disabled",
            });
            await page.evaluate(async () => {
              window.qaLocationsOffline = false;
              await window.qaClient.invalidateQueries({ queryKey: ["team-locations"] });
            });
            await dock.getByText("1 live", { exact: true }).waitFor();
          }
          await swipeHandle(wasExpanded ? "Collapse live tracking" : "Dismiss live tracking");
          await tracking.waitFor({ state: "hidden" });
          const openTeam = page.getByRole("button", { name: "Open live tracking" });
          await openTeam.waitFor();
          assert(await openTeam.getByText("View team", { exact: true }).isVisible());
          assert(await openTeam.getByText("Tracking on", { exact: true }).isVisible());
          const dockColor = await openTeam.evaluate((el) => getComputedStyle(el).backgroundColor);
          const chatColor = await page
            .locator("[data-workspace-support-trigger]")
            .evaluate((el) => getComputedStyle(el).backgroundColor);
          assert.notEqual(dockColor, chatColor, "View team must not use the full bright accent");
          assert((await openTeam.boundingBox()).height >= 44);
          assert.equal(await dock.getByRole("button", { name: "Centre salesperson" }).count(), 0);
          assert.equal(await trackingSwitch.getAttribute("aria-checked"), "true");
          if (wasExpanded) {
            await openTeam.click();
            await tracking.waitFor();
            await dock.getByRole("button", { name: "Close team locations" }).click();
            await tracking.waitFor({ state: "hidden" });
            await openTeam.waitFor();
            assert.equal(await trackingSwitch.getAttribute("aria-checked"), "true");
            await trackingSwitch.click();
            assert.equal(await trackingSwitch.getAttribute("aria-checked"), "false");
            assert.equal(
              await dock.getByRole("button", { name: "Open live tracking", exact: true }).count(),
              0,
            );
          }
        } else {
          assert(
            await dock.getByRole("button", { name: "Previous assigned household" }).isDisabled(),
          );
          assert(await dock.getByRole("button", { name: "Start review" }).isEnabled());
        }
        await page.screenshot({
          path: resolve(
            root,
            "map-bottom-" +
              width +
              (isSales ? "-sales" : "") +
              ((await page.locator('[data-explorer="expanded"]').count()) ? "-expanded" : "") +
              ".png",
          ),
          animations: "disabled",
        });
      };
      const searchForm = page.getByRole("search", { name: "Find a property" });
      const searchButton = searchForm.getByRole("button", { name: "Search properties" });
      const styleOf = (locator) =>
        locator.evaluate((element) => {
          const style = getComputedStyle(element);
          return [
            style.backgroundColor,
            style.color,
            style.borderRadius,
            style.width,
            style.height,
          ];
        });
      const ctrlStyles = () =>
        Promise.all([
          styleOf(searchButton),
          styleOf(page.locator(".map-tools").getByRole("button", { name: "Filters", exact: true })),
          // A results button can be selected in one mode but not the other.
          styleOf(
            page.locator(".map-results").getByRole("button", { name: "Results", exact: true }),
          ).then((style) => style.slice(2)),
        ]);
      let embeddedControls;
      let embeddedSearch;
      const checkSearch = async (expanded) => {
        await searchButton.click();
        const input = searchForm.getByRole("combobox");
        await input.fill("Lowell");
        const suggestion = searchForm.getByRole("option", { name: /Massachusetts town/ });
        await suggestion.waitFor();
        await searchForm.getByRole("option", { name: /22 Lowell St.*Address/ }).waitFor();
        const clear = searchForm.getByRole("button", { name: /Clear search/ });
        const clearBox = await clear.boundingBox();
        const submitBox = await searchButton.boundingBox();
        assert.equal(clearBox.x + clearBox.width, submitBox.x);
        assert(await suggestion.evaluate((element) => element.offsetHeight >= 48));
        await page.locator(".map-results").waitFor({ state: "hidden" });
        const size = await searchForm.boundingBox();
        assert(size.width >= width - 40);
        const metrics = await Promise.all([styleOf(input), styleOf(suggestion)]);
        await page.screenshot({
          path: resolve(
            root,
            "map-search-" +
              width +
              (expanded ? "-expanded" : "") +
              (page.url().includes("-sales") ? "-sales" : "") +
              ".png",
          ),
          animations: "disabled",
        });
        await clear.click();
        assert.equal(await input.inputValue(), "");
        if (expanded) await input.press("Escape");
        else await searchForm.getByRole("button", { name: "Close property search" }).click();
        await input.waitFor({ state: "hidden" });
        await page.waitForFunction(
          () => document.activeElement?.getAttribute("aria-label") === "Search properties",
        );
        return metrics;
      };
      if (width < 640) {
        const map = page.getByTestId("explorer-map");
        await page
          .getByRole("navigation", { name: "Pre-Leads workspace" })
          .waitFor({ state: "hidden" });
        const controls = await page
          .locator(".map-actions button:visible, .map-results button:visible")
          .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON()));
        assert.equal(controls.length, page.url().includes("-sales") ? 5 : 6);
        assert(
          controls.every((box) => Math.abs(box.top - controls[0].top) < 1),
          "All mobile map controls should share one row",
        );
        if (!isSales) {
          const group = page.locator(".map-results");
          assert.equal(
            await group.getByRole("button", { name: "Show my assignments", exact: true }).count(),
            1,
          );
          assert.equal(
            await group.getByRole("button", { name: "Results", exact: true }).count(),
            1,
          );
          assert.equal(await group.getByRole("button", { name: /^Saved properties/ }).count(), 1);
        }
        for (const [index, box] of controls.entries()) {
          assert(box.width >= 44 && box.height >= 44 && box.left >= 0 && box.right <= width);
          for (const other of controls.slice(index + 1))
            assert(
              box.right <= other.left ||
                other.right <= box.left ||
                box.bottom <= other.top ||
                other.bottom <= box.top,
              "Overlapping map controls",
            );
        }
        await page.screenshot({
          path: resolve(
            root,
            "compact-" + width + (page.url().includes("-sales") ? "-sales" : "") + ".png",
          ),
        });
        embeddedControls = await ctrlStyles();
        embeddedSearch = await checkSearch(false);
        await checkBottomControls();
        if (!isSales) {
          const track = page.getByRole("switch", { name: "Live sales tracking" });
          if ((await track.getAttribute("aria-checked")) === "true") await track.click();
          const initialFit = await map.getAttribute("data-focus-request");
          const initialBounds = await map.getAttribute("data-filter-bounds");
          const fullPanel = page.getByRole("complementary", {
            name: "Property details and results",
          });
          await page.evaluate(() => {
            window.qaHouseOwnerFixture = true;
            window.qaPickExplorerHome();
          });
          await fullPanel.getByRole("heading", { name: "Gas Test Street" }).waitFor();
          assert.equal(
            await fullPanel.getByRole("button", { name: "Open details", exact: true }).count(),
            0,
          );
          const ownership = fullPanel.getByRole("region", { name: "Recorded owner" });
          await ownership.getByText("QA Recorded Owner", { exact: true }).waitFor();
          await ownership.getByText("1,200 sq ft", { exact: true }).waitFor();
          const assignment = fullPanel.getByRole("region", { name: "CRM status and assignment" });
          await assignment.getByText("QA Sales Rep", { exact: true }).waitFor();
          await assignment.getByRole("button", { name: "Reassign", exact: true }).waitFor();
          assert.equal(
            await assignment.getByRole("button", { name: "Change owner", exact: true }).count(),
            0,
          );
          await fullPanel.evaluate((el) =>
            Promise.all(el.getAnimations().map((a) => a.finished.catch(() => {}))),
          );
          const screen = await map.boundingBox();
          const pane = await fullPanel.boundingBox();
          const owner = await ownership.boundingBox();
          assert(
            pane.height >= screen.height * 0.71 && pane.height <= screen.height * 0.8,
            JSON.stringify({ pane, screen }),
          );
          assert(owner.y + owner.height < pane.y + pane.height);
          assert.equal(
            await fullPanel.locator("[data-household-scroll]").evaluate((el) => el.scrollTop),
            0,
          );
          await page.screenshot({
            path: resolve(root, `map-household-details-${width}.png`),
            animations: "disabled",
          });
          if (width === 320) await swipeHandle("Dismiss property details and results");
          else await fullPanel.getByRole("button", { name: "Map", exact: true }).click();
          await fullPanel.waitFor({ state: "hidden" });
          assert.equal(await map.getAttribute("data-focus-request"), initialFit);
          assert.equal(await map.getAttribute("data-filter-bounds"), initialBounds);
          await page.evaluate(() => {
            window.qaHouseOwnerFixture = false;
            window.qaPickExplorerHome(1);
          });
          await fullPanel.getByRole("heading", { name: "Oil Test Street" }).waitFor();
          await fullPanel
            .getByRole("region", { name: "Recorded owner" })
            .getByText("Not recorded", { exact: true })
            .first()
            .waitFor();
          await fullPanel.getByRole("button", { name: "Close property details" }).click();
          await fullPanel.waitFor({ state: "hidden" });
        }
        if (!isSales && width === 390) {
          await page.evaluate(() => {
            window.qaMapFails = true;
            window.qaPanExplorer();
          });
          await page.waitForFunction(() => window.qaDirectoryReads > 0);
          await page.evaluate(() =>
            window.qaClient.invalidateQueries({ queryKey: ["parcel-municipalities"] }),
          );
          const feedback = page.locator("[data-mobile-map-feedback]");
          await feedback.getByRole("button", { name: "Retry", exact: true }).waitFor();
          await page.screenshot({
            path: resolve(root, "map-retry-390.png"),
            animations: "disabled",
          });
          const reads = await page.evaluate(() => window.qaDirectoryReads);
          await page.evaluate(() => {
            window.qaMapFails = false;
          });
          await feedback.getByRole("button", { name: "Retry", exact: true }).click();
          await page.waitForFunction((previous) => window.qaDirectoryReads > previous, reads);
          await feedback
            .getByRole("button", { name: "Retry", exact: true })
            .waitFor({ state: "hidden" });
        }
        const results = page.getByRole("complementary", { name: "Property details and results" });
        for (const name of [/^Results$/, /^Saved properties/]) {
          await page.locator(".map-results").getByRole("button", { name }).click();
          await results.waitFor();
          const collapsedDock = isSales
            ? page.getByRole("navigation", { name: "Assigned household navigation" })
            : page.getByRole("switch", { name: "Live sales tracking" });
          assert.equal(await collapsedDock.count(), 0, "The sheet must cover the dock");
          assert(
            await page.evaluate(() =>
              [...document.querySelectorAll("[data-map-dock-control]")].every(
                (control) =>
                  getComputedStyle(control).visibility === "hidden" ||
                  getComputedStyle(control).display === "none",
              ),
            ),
          );
          if (name.source === "^Results$") {
            await swipeHandle("Dismiss property details and results", 15);
            assert(await results.isVisible(), "A short drag must leave the sheet open");
          }
          const log = await swipeHandle("Dismiss property details and results");
          try {
            await results.waitFor({ state: "hidden" });
            await collapsedDock.waitFor();
          } catch (error) {
            console.error("Swipe did not dismiss", String(name), log);
            throw error;
          }
        }
        await map.dispatchEvent("dragstart");
        await page.evaluate(
          () =>
            new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
        );
        assert(await page.locator(".workspace-topbar").isVisible());
        assert(await page.locator(".map-nav-trigger").isVisible());
      }
      if (width >= 640 && !isSales) {
        await page.evaluate(() => window.qaPickExplorerHome());
        const details = page.getByRole("complementary", { name: "Property details and results" });
        await details.getByRole("heading", { name: "Gas Test Street" }).waitFor();
        assert.equal(await details.getByRole("region", { name: "Recorded owner" }).count(), 0);
        assert(await details.getByRole("heading", { name: "CRM status and owner" }).isVisible());
        assert(
          await details
            .getByRole("definition")
            .filter({ hasText: "QA Recorded Owner" })
            .isVisible(),
        );
        await details.getByRole("button", { name: "Close property details" }).click();
        await details.waitFor({ state: "hidden" });
      }
      const expand = page.getByRole("button", { name: "Expand map", exact: true });
      await expand.click();
      const bounds = await page.locator('[data-explorer="expanded"]').boundingBox();
      assert.deepEqual(bounds, { x: 0, y: 0, ...page.viewportSize() });
      if (width < 640) {
        const expandedScope = page.locator(".map-results").getByRole("button", {
          name: "Show my assignments",
          exact: true,
        });
        if (isSales) {
          assert.equal(await expandedScope.count(), 0);
        } else {
          assert.equal(await expandedScope.getAttribute("aria-pressed"), "false");
          await expandedScope.click();
          await page.getByRole("status").filter({ hasText: "Showing my assignments" }).waitFor();
          assert.equal(await expandedScope.getAttribute("aria-pressed"), "true");
          assert(await page.locator('[data-explorer="expanded"]').isVisible());
          await page.getByRole("button", { name: "Exit expanded map", exact: true }).click();
          assert.equal(await expandedScope.getAttribute("aria-pressed"), "true");
          await expand.click();
          await expandedScope.press("Space");
          assert.equal(await expandedScope.getAttribute("aria-pressed"), "false");
          assert(await page.locator('[data-explorer="expanded"]').isVisible());
          const row = await page
            .locator(".map-actions button:visible, .map-results button:visible")
            .evaluateAll((buttons) =>
              buttons.map((button) => button.getBoundingClientRect().toJSON()),
            );
          assert.equal(row.length, 6);
          assert(
            row.every(
              (rect) =>
                rect.left >= 0 && rect.right <= width && Math.abs(rect.top - row[0].top) < 1,
            ),
          );
          await page.screenshot({
            path: resolve(root, "map-scope-expanded-" + width + ".png"),
            animations: "disabled",
          });
        }
        assert.deepEqual(await ctrlStyles(), embeddedControls);
        assert.deepEqual(await checkSearch(true), embeddedSearch);
        await checkBottomControls();
        assert(await page.getByRole("button", { name: "Exit expanded map" }).isVisible());
      }
      const trigger = page.getByRole("button", { name: "Filters", exact: true });
      const filters = page.getByRole("dialog", { name: "Property filters" });
      const sheet = page.getByTestId("mobile-property-filters");
      const visibleButtons = () =>
        page
          .locator(".map-actions button:visible, .map-results button:visible")
          .evaluateAll((buttons) =>
            buttons.map((button) => {
              const { x, y, width, height } = button.getBoundingClientRect();
              return [x, y, width, height];
            }),
          );
      const checkFilterCount = async (count, initialButtons) => {
        const badge = page.getByRole("button", { name: `Filters (${count})`, exact: true });
        assert.equal(await badge.textContent(), String(count));
        assert.equal(await page.getByRole("button", { name: /^Remove .+ filter$/ }).count(), 0);
        assert.equal(
          await page.getByRole("button", { name: "Clear filters", exact: true }).count(),
          0,
        );
        assert.deepEqual(
          await visibleButtons(),
          initialButtons,
          "The count must not move the toolbar buttons",
        );
        const bounds = await badge.boundingBox();
        const number = await badge.locator("span").boundingBox();
        assert(number.x >= bounds.x && number.x + number.width <= bounds.x + bounds.width);
      };
      const expandedButtons = width < 640 ? await visibleButtons() : [];
      await trigger.click();
      await filters.waitFor();
      const expandedMap = page.locator('[data-explorer="expanded"]');
      const activeTrigger = page.getByRole("button", { name: "Filters (1)", exact: true });
      const stage = filters.getByLabel("CRM stage", { exact: true });
      if (width < 640) {
        assert.equal(await sheet.count(), 1, "Expanded mobile must open the same Filters sheet");
        assert.equal(
          await filters.getByLabel("Sales owner", { exact: true }).count(),
          page.url().includes("-sales") ? 0 : 1,
        );
        await stage.selectOption("prelead");
        assert.equal(await filters.getByRole("status").textContent(), "1 active");
        await page.screenshot({
          path: resolve(
            root,
            "map-filters-expanded-" +
              width +
              (page.url().includes("-sales") ? "-sales" : "") +
              ".png",
          ),
          animations: "disabled",
        });
        await swipeHandle("Dismiss filters");
        await filters.waitFor({ state: "hidden" });
        assert(await expandedMap.isVisible());
        await checkFilterCount(1, expandedButtons);
        await page.waitForFunction(
          () => document.activeElement?.getAttribute("aria-label") === "Filters (1)",
        );
        await activeTrigger.click();
      } else {
        assert.equal(await sheet.count(), 0, "Expanded desktop must keep the existing popover");
        assert(await filters.getByRole("button", { name: "Streets", exact: true }).isVisible());
      }
      await page.keyboard.press("Escape");
      await filters.waitFor({ state: "hidden" });
      assert(await expandedMap.isVisible());
      await page.getByRole("button", { name: "Exit expanded map", exact: true }).click();
      if (width < 640) {
        await activeTrigger.click();
        assert.equal(await stage.inputValue(), "prelead", "Filters are shared across map modes");
        await filters.getByRole("button", { name: "Reset", exact: true }).click();
        await filters.getByRole("button", { name: "Done", exact: true }).click();
        await filters.waitFor({ state: "hidden" });
      }
      const embeddedButtons = width < 640 ? await visibleButtons() : [];
      await trigger.click();
      await filters.waitFor();
      const streets = filters.getByRole("button", { name: "Streets", exact: true });
      if (width < 640) {
        assert.equal(await sheet.count(), 1);
        assert.equal(
          await filters.getByLabel("Sales owner").count(),
          page.url().includes("-sales") ? 0 : 1,
        );
        await streets.click();
        assert.equal(await streets.getAttribute("aria-pressed"), "true");
        if (width === 390) {
          await filters.getByRole("button", { name: "About CRM stage" }).click();
          const help = page.getByRole("dialog", { name: "CRM stage", exact: true });
          await help.waitFor();
          await page.keyboard.press("Escape");
          await help.waitFor({ state: "hidden" });
          assert(await filters.isVisible());
        }
        const done = filters.getByRole("button", { name: "Done", exact: true });
        const reset = filters.getByRole("button", { name: "Reset", exact: true });
        assert(await reset.isDisabled());
        await filters.getByLabel("CRM stage", { exact: true }).selectOption("prelead");
        const gas = filters.getByRole("checkbox", { name: "Gas", exact: true });
        await gas.check();
        assert.equal(await filters.getByRole("status").textContent(), "2 active");
        for (const name of ["Oil", "Electricity"])
          await filters.getByRole("checkbox", { name, exact: true }).check();
        assert.equal(await filters.getByRole("status").textContent(), "4 active");
        assert(
          await gas.evaluate((el) => el.closest("label").getBoundingClientRect().height >= 44),
        );
        await page.screenshot({
          path: resolve(
            root,
            "map-filters-" + width + (page.url().includes("-sales") ? "-sales" : "") + ".png",
          ),
          animations: "disabled",
        });
        await page.setViewportSize({ width, height: 360 });
        try {
          await page.waitForFunction(() => window.innerHeight === 360);
          await sheet.evaluate(
            () =>
              new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
          );
          const layout = await sheet.evaluate((el) => {
            const scroll = el.querySelector("[data-filter-scroll]");
            scroll.scrollTop = scroll.scrollHeight;
            const bounds = el.getBoundingClientRect();
            const footer = el.querySelector("footer").getBoundingClientRect();
            return {
              diagnostic: [
                getComputedStyle(el).maxHeight,
                bounds.y,
                bounds.height,
                scroll.clientHeight,
                scroll.scrollHeight,
                window.innerHeight,
              ],
              scrolls: scroll.scrollTop > 0,
              noOverflow:
                el.scrollWidth <= el.clientWidth && scroll.scrollWidth <= scroll.clientWidth,
              fits:
                bounds.top >= 0 &&
                bounds.bottom <= window.innerHeight &&
                footer.bottom <= window.innerHeight,
            };
          });
          const { diagnostic, ...checks } = layout;
          assert.deepEqual(
            checks,
            { scrolls: true, noOverflow: true, fits: true },
            String(diagnostic),
          );
          assert((await done.boundingBox()).height >= 44);
          await done.click();
          await filters.waitFor({ state: "hidden" });
          await checkFilterCount(4, embeddedButtons);
          const activeTrigger = page.getByRole("button", { name: "Filters (4)", exact: true });
          await page.waitForFunction(
            () => document.activeElement?.getAttribute("aria-label") === "Filters (4)",
          );
          await activeTrigger.click();
          assert(await gas.isChecked());
          await reset.click();
          assert(await reset.isDisabled());
          assert(!(await gas.isChecked()));
          assert.equal(await filters.getByLabel("CRM stage", { exact: true }).inputValue(), "all");
          assert.equal(await streets.getAttribute("aria-pressed"), "true");
          await page.keyboard.press("Escape");
          await filters.waitFor({ state: "hidden" });
          assert(await trigger.isVisible());
        } finally {
          await page.setViewportSize({ width, height: 800 });
        }
      } else {
        assert.equal(await sheet.count(), 0, "Desktop must keep the existing popover");
        assert.equal(await streets.count(), 0);
        await page.keyboard.press("Escape");
        await filters.waitFor({ state: "hidden" });
      }
    };
    if (width >= 640) assert.deepEqual(await checkBar(), householdBar);
    else {
      await page.getByRole("button", { name: "Pre-Leads", exact: true }).click();
      const mobileMapMenu = page.getByRole("navigation", { name: "Pre-Leads workspace" });
      await mobileMapMenu.waitFor();
      assert.equal(
        await mobileMapMenu.locator("..").getByText("Search workspace", { exact: true }).count(),
        0,
      );
      await page.keyboard.press("Escape");
      const supportSpacing = await page
        .locator("[data-workspace-support-trigger]")
        .evaluate((button) => {
          const top = button.closest(".workspace-topbar").getBoundingClientRect();
          const box = button.getBoundingClientRect();
          return {
            top: box.top - top.top,
            bottom: top.bottom - box.bottom,
            right: top.right - box.right,
            width: box.width,
          };
        });
      assert(supportSpacing.top >= 3 && supportSpacing.width >= 44);
      assert(Math.abs(supportSpacing.top - supportSpacing.bottom) <= 1);
      assert(Math.abs(supportSpacing.top - supportSpacing.right) <= 1);
      const scope = page.getByRole("button", { name: "Show my assignments", exact: true });
      assert.equal(await scope.textContent(), "");
      assert.equal(await scope.getAttribute("aria-pressed"), "false");
      assert.equal(await scope.locator(".lucide-clipboard-list").count(), 1);
      const inactiveColor = await scope.evaluate((el) => getComputedStyle(el).backgroundColor);
      assert((await scope.boundingBox()).width >= 44 && (await scope.boundingBox()).height >= 44);
      await scope.click();
      await page
        .getByRole("button", { name: "Show my assignments", pressed: true, exact: true })
        .waitFor();
      assert.equal(await scope.locator(".lucide-clipboard-list").count(), 1);
      assert.notEqual(
        await scope.evaluate((el) => getComputedStyle(el).backgroundColor),
        inactiveColor,
      );
      assert.equal(await page.getByRole("menu").count(), 0);
      await page.screenshot({
        path: resolve(root, "map-scope-toggle-" + width + ".png"),
        animations: "disabled",
      });
      await scope.press("Space");
      await page
        .getByRole("button", { name: "Show my assignments", pressed: false, exact: true })
        .waitFor();
      assert.equal(await scope.locator(".lucide-clipboard-list").count(), 1);
      assert.equal(
        await scope.evaluate((el) => getComputedStyle(el).backgroundColor),
        inactiveColor,
      );
    }
    await checkMapControls();
    if (width >= 640)
      assert.equal(
        await page
          .getByRole("button", { name: "All households", exact: true })
          .getAttribute("aria-pressed"),
        "true",
      );
    assert.deepEqual(await page.evaluate(() => window.qaHouseholdReads ?? []), []);
    await page.getByRole("switch", { name: "Live sales tracking" }).waitFor();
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
    await page.goto(base + "-sales");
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
    await page.context().grantPermissions(["geolocation"]);
    await page.context().setGeolocation({ longitude: -71.344, latitude: 42.6 });
    await page.goto(base + "-sales&view=properties");
    await page.getByTestId("explorer-map").waitFor();
    await checkMapControls();
    console.log(
      "PASS Admin default map, tracking access, household drawer and Sales default list",
      width,
    );
    console.log("PASS Legacy inquiries link opens the Households view at", width);
  }
  if (
    !process.env.CRM_QA_SUPPORT_ONLY &&
    !process.env.CRM_QA_TASK_ONLY &&
    !process.env.CRM_QA_EXPLORER_ONLY &&
    !process.env.CRM_QA_INQUIRIES_ONLY
  ) {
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
