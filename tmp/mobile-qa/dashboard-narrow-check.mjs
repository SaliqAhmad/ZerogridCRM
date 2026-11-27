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
const overdue = Array.from({length:6}, (_,index)=>({
  id:"task-"+index, type:"task", leadId:"lead"+index, leadName:"Fixture lead "+index,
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
  "@tanstack/react-router": `import React from 'react'; export const createFileRoute=()=> o=>({...o,useSearch:()=>location.search.includes("overview")?{tab:"overview"}:{},useNavigate:()=>()=>{}}); export const Link=({to,params,hash,children,...props})=>React.createElement('a',{ href:to.replace('$leadId',params?.leadId??'')+(hash?'#'+hash:''), ...props },children);`,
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
  for (const [width,role] of [[320,"sales"]]) {
    const page=await browser.newPage({viewport:{width,height:900},hasTouch:width<600,isMobile:width<600,locale:"en-US"});
    page.setDefaultTimeout(7000);
    const errors=[];
    page.on("pageerror",e=>{errors.push(e.message); console.error(e.stack);}); page.on("console",m=>{if(m.type()==="error") console.error(m.text());});
    await page.route("**/*",route=>{
      const url=new URL(route.request().url());
      if(url.hostname!=="crm-preview.test") return route.abort();
      return route.fulfill({path:out+url.pathname});
    });
    await page.goto("https://crm-preview.test/dashboard-check.html?"+role);
    await page.getByRole("heading",{name:"Needs attention",exact:true}).waitFor().catch(async error=>{ console.log(await page.locator("body").innerText()); throw error; });
    assert.equal(await page.getByText("3 days overdue",{exact:true}).count(),4);
    const calendarTop=await page.getByRole("heading",{name:"Calendar",exact:true}).evaluate(el=>el.getBoundingClientRect().top);
    const attentionTop=await page.getByRole("heading",{name:"Needs attention",exact:true}).evaluate(el=>el.getBoundingClientRect().top);
    assert.ok(calendarTop<attentionTop);
    const rowTone=async index=>page.getByText("Past due task "+index,{exact:true}).evaluate(el=>getComputedStyle(el.closest("li")).backgroundColor);
    assert.notEqual(await rowTone(0),await rowTone(3));
    assert.notEqual(await rowTone(0),"rgba(0, 0, 0, 0)");
    console.log(await page.evaluate(()=>Array.from(document.querySelectorAll("body *")).map(el=>[el.tagName,el.getAttribute("class"),Math.round(el.getBoundingClientRect().right)]).filter(a=>a[2]>321).slice(0,20))); const deadline=page.getByRole("button",{name:"About Past due task 0 deadline"});
    if(width<600) await deadline.tap();
    else {
      await deadline.hover();
      await page.getByRole("tooltip").filter({hasText:"Nov 16, 2026"}).waitFor();
      await deadline.click();
    }
    const help=page.getByRole("dialog",{name:"Past due task 0 deadline"});
    await help.getByText(/Nov 16, 2026/).waitFor();
    await page.keyboard.press("Escape");
    const expand=page.getByRole("button",{name:"Show all 6"}); if(width<600) { await expand.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"})); console.log(await expand.evaluate(el=>{const r=el.getBoundingClientRect();const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {r:r.toJSON(),hit:hit?.outerHTML.slice(0,190),scrollY,innerWidth,visualViewport:window.visualViewport && {scale:window.visualViewport.scale,offsetTop:window.visualViewport.offsetTop,width:window.visualViewport.width},scrollWidth:document.documentElement.scrollWidth};})); await page.screenshot({path:"tmp/mobile-qa/dashboard-narrow.png"}); await expand.tap(); } else await expand.click();
    assert.equal(await page.getByText("3 days overdue",{exact:true}).count(),6);
    const collapse=page.getByRole("button",{name:"Show fewer"}); if(width<600) { await collapse.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"})); await collapse.tap(); } else await collapse.click();
    const agenda=page.getByRole("region",{name:"Selected date agenda"});
    await agenda.getByText("Call about quote",{exact:true}).waitFor();
    assert.equal(await agenda.getByText("Manual J",{exact:true}).count(),role==="admin"?1:0);
    assert.equal(await page.getByLabel("Team member",{exact:true}).count(),role==="admin"?1:0);
    if(role==="admin") {
      await page.getByLabel("Team member",{exact:true}).selectOption("two");
      await agenda.getByText("Manual J",{exact:true}).waitFor();
      assert.equal(await agenda.getByText("Call about quote",{exact:true}).count(),0);
      const nextDate=page.getByRole("button",{name:/November 25th.*, 1 due/});
      if(width<600) await nextDate.tap(); else { await nextDate.focus(); await page.keyboard.press("ArrowLeft"); await page.getByRole("button",{name:/November 24th/}).evaluate(el=>{ if(document.activeElement!==el) throw new Error("Calendar focus did not move"); }); await page.keyboard.press("ArrowRight"); await page.keyboard.press("Enter"); }
      await agenda.getByText("Confirm installation",{exact:true}).waitFor();
      assert.equal(await agenda.getByRole("link",{name:/open task/i}).getAttribute("href"),"/leads/lead3#task-3");
      await page.getByLabel("Work type",{exact:true}).selectOption("workflow");
      await agenda.getByText("Nothing due on this date.").waitFor();
    }
    const grid=page.getByRole("grid",{name:/November 2026/});
    await grid.waitFor();
    await page.getByRole("button",{name:/next month/i}).click();
    await page.getByRole("grid",{name:/December 2026/}).waitFor();
    await page.getByRole("button",{name:"Today",exact:true}).click();
    await grid.waitFor();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),true);
    if(width===1440) {
      await page.goto("https://crm-preview.test/dashboard-check.html?overview");
      await page.getByText("Pipeline distribution",{exact:true}).waitFor();
      assert.equal(await page.getByText(/^(Leads|Value) by service$/).count(),0);
      assert.equal(await page.getByRole("heading",{name:"Calendar",exact:true}).count(),0);
    }
    assert.deepEqual(errors,[]);
    console.log("PASS dashboard calendar and deadline help",width,role);
    await page.close();
  }
} finally {await browser.close();}











