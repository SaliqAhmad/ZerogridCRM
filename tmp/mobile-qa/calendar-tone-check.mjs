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
work.push(...Array.from({length:8},(_,i)=>({...work[0],id:"task-extra"+i,title:"Extra appointment "+i}))); const overdue = Array.from({length:12}, (_,index)=>({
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
  page.on("pageerror",error=>errors.push(error.message));
  await page.route("**/*",route=>{
    const url=new URL(route.request().url());
    return url.hostname==="crm-preview.test" ? route.fulfill({path:out+url.pathname}) : route.abort();
  });
  await page.goto("https://crm-preview.test/dashboard-check.html?"+role);
  const tabs=page.getByRole("tablist",{name:"Dashboard sections"});
  assert.equal(await tabs.getByRole("tab",{name:"Schedule"}).getAttribute("aria-selected"),"true");
  assert.equal(await tabs.getByRole("tab",{name:"Calendar"}).count(),0);
  assert.equal(await page.getByText("3 days overdue",{exact:true}).count(),12);
  const attention=page.getByRole("region",{name:"Needs attention"});
  const overdueList=attention.getByRole("list",{name:"Overdue items"}); assert.equal(await overdueList.getByRole("listitem").count(),12); await overdueList.focus(); await page.keyboard.press("End"); await page.waitForFunction(()=>document.querySelector("ul[aria-label=\"Overdue items\"]").scrollTop>0); const details=attention.getByRole("button",{name:"View all overdue"});
  const action=attention.getByRole("link",{name:"Open task Past due task 0",exact:true}); assert.equal((await action.textContent()).trim(),"");assert.equal(await action.locator("svg").count(),1);assert.equal(await action.getAttribute("href"),"/leads/lead0#task-0"); assert.ok((await action.boundingBox()).width>=44); assert.ok(await action.evaluate(el=>{const row=el.closest("li").getBoundingClientRect(),link=el.getBoundingClientRect();return link.right<=row.right && link.top>=row.top && link.bottom<=row.bottom;})); const deadline=attention.getByRole("button",{name:/3 days overdue.*Past due task 0 deadline/}); if(mobile) await deadline.tap(); else {await deadline.focus(); await page.getByRole("tooltip").filter({hasText:"Nov 16, 2026"}).waitFor(); await page.keyboard.press("Enter");} const deadlinePopover=page.getByRole("dialog",{name:"Past due task 0 deadline"}); await deadlinePopover.getByText(/Nov 16, 2026/).waitFor(); await page.keyboard.press("Escape"); await deadlinePopover.waitFor({state:"hidden"}); if(mobile) await details.tap(); else {await details.focus();await page.keyboard.press("Enter");}
  const dialog=page.getByRole("dialog",{name:"Overdue work"});
  await dialog.waitFor();
  assert.equal(await dialog.getByRole("listitem").count(),12);
  await dialog.evaluate(async el=>{await Promise.all(el.getAnimations().map(animation=>animation.finished));}); const bounds=await dialog.boundingBox();
  if(mobile) { assert.equal(Math.round(bounds.width),width); assert.equal(Math.round(bounds.height),900); }
  else { assert.ok(bounds.width<width); assert.ok(Math.abs(bounds.x+bounds.width/2-width/2)<2); }
  const results=dialog.getByRole("region",{name:"Overdue results"}); await results.evaluate(el=>el.scrollTop=el.scrollHeight); assert.ok(await results.evaluate(el=>el.scrollTop>0)); const workflows=dialog.getByRole("button",{name:"Workflows 8"}); await workflows.click(); assert.equal(await workflows.getAttribute("aria-pressed"),"true"); assert.equal(await results.evaluate(el=>el.scrollTop),0);
  assert.equal(await dialog.getByRole("listitem").count(),8);
  assert.equal(await dialog.getByRole("link",{name:/open lead/i}).count(),8);
  await dialog.getByRole("button",{name:/deadline/}).first().click();
  const help=page.getByRole("dialog",{name:/deadline/}); await help.waitFor();
  await page.keyboard.press("Escape"); await help.waitFor({state:"hidden"}); await dialog.getByRole("button",{name:"Close",exact:true}).click();
  await dialog.waitFor({state:"hidden"});
  assert.ok(await details.evaluate(el=>document.activeElement===el)); await details.click(); await dialog.waitFor(); assert.equal(await dialog.getByRole("listitem").count(),12); await page.keyboard.press("Escape"); await dialog.waitFor({state:"hidden"}); assert.ok(await details.evaluate(el=>document.activeElement===el));
  const agenda=page.getByRole("region",{name:"Selected date agenda"});
  await agenda.getByText("Call about quote",{exact:true}).waitFor(); assert.ok(await agenda.evaluate(el=>el.parentElement.contains(document.querySelector("[aria-labelledby=dashboard-attention-title]")))); const agendaAction=agenda.getByRole("link",{name:"Open task for Call about quote"});assert.equal((await agendaAction.textContent()).trim(),""); assert.equal(await agendaAction.locator("svg").count(),1); assert.equal(await agendaAction.getAttribute("href"),"/leads/lead1#task-1"); const scheduled=agenda.getByRole("list",{name:"Scheduled items"}); assert.equal(await scheduled.getByRole("listitem").count(),role==="admin"?11:10); await scheduled.evaluate(el=>el.scrollTop=el.scrollHeight); assert.ok(await scheduled.evaluate(el=>el.scrollTop>0));
  assert.equal(await page.getByLabel("Team member",{exact:true}).count(),role==="admin"?1:0);
  assert.equal(await agenda.getByText("Manual J",{exact:true}).count(),role==="admin"?1:0);
  assert.ok(await agenda.evaluate(el=>el.getBoundingClientRect().bottom) <= await attention.evaluate(el=>el.getBoundingClientRect().top)); const monthGrid=page.getByRole("grid",{name:/November 2026/});
  const tones=async locator=>locator.evaluate(el=>{const styles=getComputedStyle(el); const sample=document.createElement("span"); sample.style.backgroundColor="var(--brand-soft)"; el.append(sample);const selected=getComputedStyle(sample).backgroundColor;sample.remove();return { fill:styles.backgroundColor,border:styles.borderTopColor,selected };}); if(mobile){
    const week=page.getByRole("group",{name:"Days of the week"});
    await week.waitFor();
    assert.equal(await week.getByRole("button").count(),7);
    assert.equal(await monthGrid.count(),0); const selected=await tones(week.getByRole("button",{name:/November 19th.*due/})); const empty=await tones(week.getByRole("button",{name:/November 20th/})); assert.equal(selected.fill,selected.selected); assert.notEqual(selected.border,empty.border);
    await page.getByRole("button",{name:"Next week"}).tap();
    await page.getByRole("button",{name:"Next week"}).tap();
    await week.getByRole("button",{name:/November 30th.*, 1 due/}).tap(); await agenda.getByText("November visit",{exact:true}).waitFor(); await week.getByRole("button",{name:/December 1st.*, 1 due/}).tap();
    await agenda.getByText("December visit",{exact:true}).waitFor();
    await page.getByRole("button",{name:"Month",exact:true}).tap();
    await page.getByRole("grid",{name:/December 2026/}).waitFor();
    await agenda.getByText("December visit",{exact:true}).waitFor();
    await page.getByRole("button",{name:"Today",exact:true}).tap();
    await monthGrid.waitFor();
    await page.getByRole("button",{name:"Week",exact:true}).tap();
    await week.waitFor();
  }else {
    await monthGrid.waitFor();
    const busy=monthGrid.getByRole("button",{name:/November 19th.*, 11 due/});
    await busy.getByText("Call about quote",{exact:true}).waitFor();
    await busy.getByText("+9 more",{exact:true}).waitFor();
    const selected=await tones(busy); const empty=await tones(monthGrid.getByRole("button",{name:/November 20th/})); assert.equal(selected.fill,selected.selected); assert.notEqual(selected.border,empty.border); await busy.focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    await agenda.getByText("Nothing due on this date.",{exact:true}).waitFor();
    await page.getByRole("button",{name:"Today",exact:true}).click();
    await page.getByLabel("Team member",{exact:true}).selectOption("two");
    await agenda.getByText("Manual J",{exact:true}).waitFor();
    assert.equal(await agenda.getByText("Call about quote",{exact:true}).count(),0);
  }
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.ok(await tabs.evaluate(el=>el.getBoundingClientRect().top+scrollY<330));
  await tabs.getByRole("tab",{name:"Due today"}).click(); await page.getByText("Nothing Due Today",{exact:true}).waitFor(); assert.equal(await page.getByRole("heading",{name:"Calendar",exact:true}).count(),0); await tabs.getByRole("tab",{name:"Schedule"}).click();
  await page.getByRole("heading",{name:"Needs attention",exact:true}).waitFor();
  assert.deepEqual(errors,[]);
  console.log("PASS calendar tab, responsive views and filters",width,role);
  await page.close();
 }
} finally {await browser.close();}









