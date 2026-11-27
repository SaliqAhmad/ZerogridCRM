import { build } from "../../node_modules/vite/dist/node/index.js";
import react from "../../node_modules/@vitejs/plugin-react/dist/index.js";
import tailwind from "../../node_modules/@tailwindcss/vite/dist/index.mjs";
import { chromium } from "./node_modules/playwright-core/index.mjs";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const root = resolve("tmp/mobile-qa");
const out = resolve(root, "dashboard-check-dist");
const work = [
  { id: "task-1", kind: "task", title: "Call about quote", date: "2026-11-19", leadId: "lead1", leadName: "Ana", assigneeIds: ["one"] },
  { id: "wf-2", kind: "workflow", title: "Manual J", date: "2026-11-19", leadId: "lead2", leadName: "Bea", assigneeIds: ["two"] },
  { id: "task-3", kind: "task", title: "Confirm installation", date: "2026-11-25", leadId: "lead3", leadName: "Cat", assigneeIds: ["two"] },
];
work.push({ ...work[0], id:"task-4", title:"Third item" }, { ...work[0], id:"task-5", title:"December visit", date:"2026-12-01" }, { ...work[0], id:"task-6", title:"November visit", date:"2026-11-30" });
work.push(...Array.from({length:120},(_,i)=>({...work[0],id:"task-extra"+i,title:"Extra appointment "+i}))); const overdue = Array.from({length:12}, (_,index)=>({
  id:"task-"+index, type:index<4?"task":"workflow", leadId:"lead"+index, leadName:"Fixture lead "+index,
  title:"Past due task "+index, status:"overdue", severity:index<3?"critical":"overdue", dueDate:"2026-11-16", dueDateFormatted:"Nov 16, 2026",
  daysRemaining:-3, assignedTo:{id:"one",name:"Alex"}, urgencyLabel:"3 days past deadline", phone:"1111111111", email:"fixture@example.test",
}));
const getDashboard = { operations: {counts:{overdue:6,dueToday:0,upcoming:0,activeInstallations:0},overdueItems:overdue,dueTodayItems:[],upcomingItems:[],activeInstallations:[],stageDistribution:[]},totals:{leads:7,won:1,lost:0,open:6,pipelineValue:null,wonValue:null,avgDealValue:null,winRate:100,newLast30:1},pipeline:[],bySource:[],byService:[],topLeads:[],recent:[] };
const people = [{id:"one",name:"Alex"},{id:"two",name:"Blair"}];
writeFileSync(resolve(root,"dashboard-check.html"), '<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/dashboard-check.tsx"></script>');
writeFileSync(resolve(root,"dashboard-check.tsx"), `
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
  import {Route} from '@/routes/_authenticated/dashboard';
  import '@/styles.css';
  createRoot(document.getElementById('root')).render(<QueryClientProvider client={new QueryClient()}><div className="workspace-light"><Route.component/></div></QueryClientProvider>);
`);
const mocks = {
  "@tanstack/react-router": `import React from 'react'; let setSearch; export const createFileRoute=()=>o=>({...o,useSearch:()=>{const [search,set]=React.useState({}); setSearch=set; return search;}, useNavigate:()=>({search})=>setSearch(search)}); export const Link=({to,params,hash,children,...props})=>React.createElement('a',{ href:to.replace('$leadId',params?.leadId??'')+(hash?'#'+hash:''), ...props },children);`,
  "@tanstack/react-start": "export const useServerFn=fn=>fn;",
  "@/components/app/workspace": `export const useWorkspace=()=>({activeOrg:{org_id:'org',name:'ZeroGrid',custom_role:location.search.includes('sales')?'sales':'admin'},session:{userId:'one'}}); export const ListSkeleton=()=>null; export const CircularLoader=()=>null;`,
  "@/components/app/household-sales": "export const SalesPerformance=()=>null;",
  "@/components/app/leads-ui": "export const NewLeadDialog=()=>null;export const StatusBadge=()=>null;",
  "@/components/app/tasks-ui": `export const TaskRow=()=>null;export const todayLocal=(d=new Date(2026,10,19))=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');`,
  "@/components/app/profile-avatar": "export const ProfileAvatar=()=>null;",
  "@/lib/orgs.functions": `export const getDashboard=async()=>(${JSON.stringify(getDashboard)});`,
  "@/lib/tasks.functions": "export const listMyTasks=async()=>({today:[],overdue:[],upcoming:[]});",
  "@/lib/dashboard-calendar.functions": `export const getDashboardCalendar=async({data})=>{
    const isAdmin=!location.search.includes('sales');
    return {items:${JSON.stringify(work)}.filter(i=>i.date.startsWith(data.month)&&(isAdmin||i.assigneeIds.includes('one'))),people:${JSON.stringify(people)},canViewTeam:isAdmin,tasksUnavailable:false};
  };`,
};
mocks["./tasks-ui"] = mocks["@/components/app/tasks-ui"];
mocks["./workspace"] = mocks["@/components/app/workspace"];
const plugin={
  name:"dashboard-fixture",enforce:"pre",
  resolveId(id) { const k=Object.keys(mocks).find(k=>k===id||(k.startsWith("@/")&&id.replaceAll("\\","/").replace(/\.tsx?$/,"").endsWith("/src/"+k.slice(2)))); if(k)return "\0mock:"+k; },
  load(id){ if(id.startsWith("\0mock:"))return mocks[id.slice(6)]; },
};
await build({root,configFile:false,plugins:[plugin,react(),tailwind()],resolve:{alias:{"@":resolve("src")}},build:{outDir:out,rollupOptions:{input:resolve(root,"dashboard-check.html")}}});
const browser=await chromium.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true});


try {
 for (const [width,role] of [[1440,"admin"],[390,"admin"],[320,"sales"]]) {
  const mobile=width<768;
  const page=await browser.newPage({viewport:{width,height:900},hasTouch:mobile,isMobile:mobile,locale:"en-US"});
  page.setDefaultTimeout(6000);
  const errors=[];
  page.on("pageerror",error=>errors.push(error.message)); page.on("console",message=>console.log(message.text()));
  await page.route("**/*",route=>{
    const url=new URL(route.request().url());
    return url.hostname==="crm-preview.test" ? route.fulfill({path:out+url.pathname}) : route.abort();
  });
  await page.goto("https://crm-preview.test/dashboard-check.html?"+role);
  const attention=page.getByRole("region",{name:"Needs attention"});
  await attention.getByRole("button",{name:"View all overdue"}).waitFor();
  assert.equal(await page.getByRole("dialog",{name:/Agenda for/}).count(),0);
  assert.equal(await page.getByText("Today’s agenda",{exact:true}).count(),0);
  const dates=mobile?page.getByRole("group",{name:"Days of the week"}):page.getByRole("grid",{name:/November 2026/});
  const trigger=dates.getByRole("button",{name:/November 19th.*due/});
  if(mobile) await trigger.tap(); else { await trigger.focus(); await page.keyboard.press("Enter"); }
  const agenda=page.getByRole("dialog",{name:/Agenda for.*Nov 19/});
  await agenda.getByText("Call about quote",{exact:true}).waitFor();
  assert.equal(await agenda.getByText("Manual J",{exact:true}).count(),role==="admin"?1:0);
  assert.equal(await agenda.getByRole("link",{name:"Open task for Call about quote"}).getAttribute("href"),"/leads/lead1#task-1");
  await agenda.evaluate(async el=>{await Promise.all(el.getAnimations().map(animation=>animation.finished));});
  const list=agenda.getByRole("region",{name:"Day schedule"});
  assert.ok(await list.evaluate(el=>el.scrollHeight>el.clientHeight)); assert.equal(await list.getByRole("listitem").count(),role==="admin"?123:122); const headerBefore=await agenda.getByRole("heading").boundingBox(); await list.evaluate(el=>el.scrollTop=el.scrollHeight); assert.ok(await list.evaluate(el=>Math.abs(el.scrollHeight-el.clientHeight-el.scrollTop)<2)); assert.equal((await agenda.getByRole("heading").boundingBox()).y,headerBefore.y);
  const close=agenda.getByRole("button",{name:mobile?"Close":"Close agenda",exact:true});
  await agenda.evaluate(async el=>{await Promise.all(el.getAnimations().map(animation=>animation.finished));});
  if(!mobile) console.log(await agenda.evaluate(el=>({wrapper:el.parentElement.outerHTML.slice(0,450), active:document.activeElement?.outerHTML.slice(0,180), errors:window.agendaDiagnostic}))); const bounds=await agenda.boundingBox();
  if(mobile) {
    assert.ok(Math.abs(bounds.y+bounds.height-900)<3);
    await close.tap();
  } else {
    const anchor=await trigger.boundingBox();
    console.log({bounds,anchor,side:await agenda.getAttribute("data-side")}); assert.ok(Math.abs(bounds.x-(anchor.x+anchor.width))<12 || Math.abs(bounds.x+bounds.width-anchor.x)<12);
    await page.keyboard.press("Escape");
  }
  await agenda.waitFor({state:"hidden"});
  await page.waitForFunction(()=>document.activeElement?.getAttribute("aria-label")?.includes("November 19th"));
  const empty=dates.getByRole("button",{name:/November 20th/});
  if(mobile) await empty.tap(); else { await empty.focus(); await page.keyboard.press("Space"); }
  const emptyAgenda=page.getByRole("dialog",{name:/Agenda for.*Nov 20/});
  await emptyAgenda.getByText("Nothing due on this date.").waitFor();
  if(mobile) await emptyAgenda.getByRole("button",{name:"Close",exact:true}).tap();
  else await page.getByRole("heading",{name:"Dashboard",exact:true}).click();
  await emptyAgenda.waitFor({state:"hidden"});
  if(mobile){
    await page.getByRole("button",{name:"Month",exact:true}).tap();
    await page.getByRole("grid",{name:/November 2026/}).getByRole("button",{name:/November 19th.*due/}).tap();
    await agenda.getByText("Call about quote",{exact:true}).waitFor();
  }
  assert.deepEqual(errors,[]);
  console.log("PASS on-demand agenda",width,role);
  await page.close();
 }
} finally {await browser.close();}





