import { build } from "../../node_modules/vite/dist/node/index.js";
import react from "../../node_modules/@vitejs/plugin-react/dist/index.js";
import tailwind from "../../node_modules/@tailwindcss/vite/dist/index.mjs";
import { chromium } from "./node_modules/playwright-core/index.mjs";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const root=resolve("tmp/mobile-qa"),out=resolve(root,"support-dock-dist");
writeFileSync(resolve(root,"support-dock.html"),'<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/support-dock.tsx"></script>');
writeFileSync(resolve(root,"support-dock.tsx"),[
"import React from 'react'; import {createRoot} from 'react-dom/client';",
"import {QueryClient,QueryClientProvider} from '@tanstack/react-query';",
"import {WorkspaceShell} from '@/components/app/workspace';",
"import {openSupportConversation} from '@/lib/support-navigation';",
"import '@/styles.css';",
"createRoot(document.getElementById('root')).render(<QueryClientProvider client={new QueryClient()}><WorkspaceShell><div className='relative h-full'><button className='absolute right-4 bottom-4' onClick={e=>e.currentTarget.textContent='Clicked'}>Workspace action</button><button onClick={()=>openSupportConversation('org','thread')}>Open support alert</button></div></WorkspaceShell></QueryClientProvider>);"
].join("\n"));
const mocks={
 "@tanstack/react-start":"export const useServerFn=fn=>fn;",
 "@tanstack/react-router":"export const useNavigate=()=>()=>{}; export const useRouterState=({select})=>select({location:{pathname:'/dashboard'}});",
 "@/integrations/supabase/client":"const channel={on(){return this},subscribe(){return this}};export const supabase={channel:()=>channel,removeChannel(){},auth:{signOut:async()=>{}}};",
 "@/lib/orgs.functions":"export const getSessionSummary=async()=>({userId:location.search.includes('agent')?'agent':'member',email:'qa@example.test',fullName:'CRM Member',memberships:[{org_id:'org',role:'admin',name:'ZeroGrid',slug:'zerogrid',theme:null,permissions:['leads.view']} ]});",
 "@/lib/leads.functions":"export const getInboxCount=async()=>({count:0});",
 "@/lib/tasks.functions":"export const getMyTaskCount=async()=>({count:0});",
 "./workspace-search":"export const WorkspaceSearch=()=>null;",
 "./workspace-notifications":"export const WorkspaceNotifications=()=>null;",
 "./workspace-navigation":"export const WorkspaceNavigation=()=>null;",
 "@/lib/workspace-notifications.functions":"export const getSupportUnread=async()=>({unread:2-(window.readSupportThreads?.size??0)}); export const markWorkspaceNotificationsRead=async({data})=>{if(data.item.kind!=='support'||data.through!=='2026-11-19T10:00:00Z') throw new Error('Invalid read cutoff'); (window.readSupportThreads??=new Set()).add(data.item.id); return {ok:true};};",
 "@/lib/support.functions":[
   "const threads=[{id:'thread',subject:'Estimate help',requester_id:'member',resolved_at:null,delete_after:null},{id:'resolved',subject:'Map question',requester_id:'member',resolved_at:'2026-11-18',delete_after:'2026-11-21'}];",
   "const messages={thread:[{id:1,sender_id:'member',body:'Example private message',created_at:'2026-11-19'}]};",
   "const user=()=>location.search.includes('agent')?'agent':'member';",
   "export const readSupport=async({data})=>({unavailable:false,threads:structuredClone(threads),messages:structuredClone(messages[data.threadId]??[]),unreadThrough:data.threadId==='thread'&&!window.readSupportThreads?.has(data.threadId)?'2026-11-19T10:00:00Z':null,agentIds:['agent'],people:{member:'Casey Taylor',agent:'Support Agent'},hasOlder:false});",
   "export const writeSupport=async({data})=>{let id=data.threadId;if(data.action==='create'){id='new';threads.unshift({id,subject:data.subject,requester_id:user(),resolved_at:null,delete_after:null});} const thread=threads.find(t=>t.id===id); if(data.action==='resolve'){thread.resolved_at='2026-11-19';thread.delete_after='2026-11-21';} if(data.action==='reopen'){thread.resolved_at=null;thread.delete_after=null;} if(data.body){(messages[id]??=[]).push({id:Date.now(),sender_id:user(),body:data.body,created_at:'2026-11-19'});} return {id};};"
 ].join("\n"),
};
const mock={name:"support-dock-fixture",enforce:"pre",resolveId(id){const key=Object.keys(mocks).find(k=>k===id||(k.startsWith("@/")&&id.replaceAll("\\","/").replace(/\.tsx?$/,"").endsWith("/src/"+k.slice(2))));return key?"\0mock:"+key:null;},load(id){if(id.startsWith("\0mock:"))return mocks[id.slice(6)];}};
await build({root,configFile:false,plugins:[mock,react(),tailwind()],resolve:{alias:{"@":resolve("src")}},build:{outDir:out,rollupOptions:{input:resolve(root,"support-dock.html")}}});
const browser=await chromium.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true});
try {
 for(const [width,height,role] of [[1440,900,"agent"],[390,650,"member"],[320,568,"agent"]]){
   const page=await browser.newPage({viewport:{width,height},hasTouch:width<1024,isMobile:width<1024});
   const errors=[];page.on("pageerror",error=>errors.push(error.message));page.setDefaultTimeout(7000);
   await page.route("**/*",route=>{const url=new URL(route.request().url());return url.hostname==="crm-preview.test"&&/\.(html|css|js)$/.test(url.pathname)?route.fulfill({path:out+url.pathname}):route.abort();});
   await page.goto("https://crm-preview.test/support-dock.html?"+role);
   const trigger=page.getByRole("button",{name:/^Support(,|$)/});
   await page.getByRole("button",{name:"Support, 2 unread conversations",exact:true}).waitFor(); await trigger.waitFor();assert.ok(await trigger.evaluate(el=>!!el.closest("header")));
   const workspace=page.locator("main#workspace-content");
   const closedBounds=await workspace.boundingBox();
   const action=page.getByRole("button",{name:"Workspace action"});
   const actionBounds=await action.boundingBox();
   assert.ok((await trigger.boundingBox()).y+44<actionBounds.y);
   await action.click();
   await trigger.click();
   const panel=page.getByRole("dialog",{name:/^Support(,|$)/});
   await panel.getByRole("button",{name:"New request",exact:true}).waitFor();
   const bounds=await panel.boundingBox(),main=await workspace.boundingBox();
   if(width>=1024) {assert.ok(main.width<closedBounds.width);assert.ok(main.x+main.width<=bounds.x+1);assert.ok((await page.getByRole("button",{name:"Clicked"}).isEnabled()));}
   else {assert.equal(Math.round(bounds.width),width);assert.equal(Math.round(bounds.y+bounds.height),height);assert.equal(await panel.getAttribute("aria-modal"),null);assert.equal(await page.getByRole("button",{name:"Clicked"}).count(),0);}
   const search=panel.getByRole("searchbox",{name:"Search support conversations"});
   if(role==="agent") {
     await panel.getByRole("heading",{name:"Support inbox"}).waitFor();
     assert.equal(await panel.getByRole("button",{name:/Map question/}).count(),0);
     await panel.getByRole("button",{name:/^Resolved 1$/}).click();
     await panel.getByRole("button",{name:/Map question/}).waitFor();
     await panel.getByRole("button",{name:/^Open 1$/}).click();
     await search.fill("Casey"); await panel.getByRole("button",{name:/Estimate help/}).click();
     const transcript=panel.getByRole("list",{name:"Conversation messages"});
     await transcript.getByText("Example private message").waitFor();
     await panel.getByRole("textbox",{name:"Support message"}).fill("Agent reply");
     await panel.getByRole("button",{name:"Send reply",exact:true}).click();
     await transcript.getByText("Agent reply",{exact:true}).waitFor();
     await panel.getByRole("button",{name:"Mark resolved"}).click();
     const end=transcript.getByRole("listitem").last(); await end.getByText("Conversation resolved",{exact:true}).waitFor();
     assert.equal(await panel.getByRole("textbox",{name:"Support message"}).count(),0);
   } else {
     await panel.getByRole("heading",{name:"Your conversations"}).waitFor();
     await search.fill("no matches"); await panel.getByText("No conversations match your search.").waitFor();
     await panel.getByRole("button",{name:"New request",exact:true}).click();
     const subject=panel.getByRole("textbox",{name:"Subject",exact:true});
     await page.waitForFunction(()=>document.activeElement?.getAttribute("placeholder")==="Summarize the issue");
     await subject.fill("Follow-up question");
     await panel.getByRole("textbox",{name:"Support message"}).fill("Draft issue");
     await panel.getByRole("button",{name:"Close Support",exact:true}).click();
     await panel.waitFor({state:"hidden"});
     await trigger.click();
     assert.equal(await panel.getByRole("textbox",{name:"Support message"}).inputValue(),"Draft issue");
     await panel.getByRole("button",{name:"Send request",exact:true}).click();
     await panel.getByRole("heading",{name:"Follow-up question"}).waitFor();
     await panel.getByText("Draft issue",{exact:true}).waitFor();
     assert.equal(await panel.getByRole("button",{name:"Mark resolved"}).count(),0);
   }
   await page.keyboard.press("Escape");
   await panel.waitFor({state:"hidden"});
   await page.waitForFunction(()=>document.activeElement?.getAttribute("aria-label")?.startsWith("Support"));
   if(role==="agent") await page.getByRole("button",{name:"Support, 1 unread conversation",exact:true}).waitFor(); else await page.getByRole("button",{name:"Support, 2 unread conversations",exact:true}).waitFor(); await page.getByRole("button",{name:"Open support alert"}).click();
   await panel.getByRole("heading",{name:"Estimate help"}).waitFor();
   await page.waitForFunction(()=>window.readSupportThreads?.size===1); assert.deepEqual(errors,[]);
   console.log("PASS support dock and workflows",width,role);
   await page.close();
 }
} finally {await browser.close();}



