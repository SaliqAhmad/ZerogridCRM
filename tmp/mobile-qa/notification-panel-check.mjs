import { build } from "../../node_modules/vite/dist/node/index.js";
import react from "../../node_modules/@vitejs/plugin-react/dist/index.js";
import tailwind from "../../node_modules/@tailwindcss/vite/dist/index.mjs";
import { chromium } from "./node_modules/playwright-core/index.mjs";
import { writeFileSync,readFileSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const root=resolve("tmp/mobile-qa");
writeFileSync(resolve(root,"notification-preview.html"),'<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/notification-preview.tsx"></script>');

writeFileSync(resolve(root,"notification-preview.tsx"),`
import React from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { WorkspaceNotifications } from '@/components/app/workspace-notifications';
import '@/styles.css';
createRoot(document.getElementById('root')).render(<QueryClientProvider client={new QueryClient()}><main className="workspace-light flex justify-end p-3"><WorkspaceNotifications orgId="org" userId="user" canViewLeads/></main></QueryClientProvider>);
`);
const mock={name:"notification-fixture",enforce:"pre",resolveId(id){if(id==="@tanstack/react-start" || id==="@tanstack/react-router" || /\/workspace-notifications\.functions(\.ts)?$/.test(id)) return "\0mock:"+id;},load(id){
 if(id==="\0mock:@tanstack/react-start") return "export const useServerFn = fn => fn;";
 if(id==="\0mock:@tanstack/react-router") return "export const useNavigate=()=>options=>{window.destination=options};";
 if(id.startsWith("\0mock:")) return `
 export const NOTIFICATION_PAGE_SIZE=30;
 const base={occurred_at:'2026-11-18T12:00:00Z'};
 let items=[{...base,kind:'task',target_id:'a',read_at:null,title:'Task assigned',detail:'Call homeowner',lead_id:'lead'},{...base,kind:'support',target_id:'b',read_at:base.occurred_at,title:'Support activity',detail:'Estimate question'}];
 export async function listWorkspaceNotifications({data}){return {notifications:data.unreadOnly?items.filter(x=>!x.read_at):items,unread:items.filter(x=>!x.read_at).length,total:items.length,through:base.occurred_at,unavailable:false};}
 export async function markWorkspaceNotificationsRead(){items=items.map(x=>({...x,read_at:base.occurred_at}));return {ok:true};}
 `;
}};
const out=resolve(root,"notification-preview-dist"); await build({root,configFile:false,plugins:[mock,react(),tailwind()],resolve:{alias:{"@":resolve("src")}},build:{outDir:out,rollupOptions:{input:resolve(root,"notification-preview.html")}}});

const browser=await chromium.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true});
try{
 for(const width of [1440,320]){
  const page=await browser.newPage({viewport:{width,height:568}});
  await page.route("https://crm-preview.test/**",async route=>{
    const file=new URL(route.request().url()).pathname;
    if(!/\.(html|js|css)$/.test(file))return route.fulfill({status:404});
    await route.fulfill({path:out+file});
  });
  await page.goto("https://crm-preview.test/notification-preview.html");
  await page.getByRole("button",{name:"Notifications, 1 unread"}).click();
  const panel=page.getByRole("dialog",{name:"Notifications"});
  await panel.getByText("Estimate question").waitFor();
  const box=await panel.boundingBox();
  assert(box.x>=0 && box.x+box.width<=width);
  await panel.getByRole("button",{name:"Unread",exact:true}).click();
  await panel.getByText("Call homeowner").waitFor();
  assert.equal(await panel.getByText("Estimate question").count(),0);
  await panel.getByRole("button",{name:"Mark all read"}).click();
  await panel.getByText("No unread notifications.").waitFor();
  assert(await panel.getByRole("button",{name:"Mark all read"}).isDisabled());
  await panel.getByRole("button",{name:"All",exact:true}).click();
  await panel.getByText("Estimate question").waitFor();
  await page.close();
 }
 console.log("Notification filters, mark all read, and panel layout passed at desktop and 320px");
}finally{await browser.close();}
