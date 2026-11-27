import { build } from "../../node_modules/vite/dist/node/index.js";
import react from "../../node_modules/@vitejs/plugin-react/dist/index.js";
import tailwind from "../../node_modules/@tailwindcss/vite/dist/index.mjs";
import { chromium } from "./node_modules/playwright-core/index.mjs";
import { writeFileSync,readFileSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const root=resolve("tmp/mobile-qa");
writeFileSync(resolve(root,"support-preview.html"),'<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/support-preview.tsx"></script>');
writeFileSync(resolve(root,"support-preview.tsx"),`
import React from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SupportChat } from '@/components/app/support-chat'; import { openSupportConversation } from '@/lib/support-navigation';
import '@/styles.css';
createRoot(document.getElementById('root')).render(<QueryClientProvider client={new QueryClient()}><main className="workspace-light min-h-screen bg-background p-4"><button onClick={e=>e.currentTarget.textContent='Clicked'}>Workspace action</button><button onClick={()=>openSupportConversation('org','thread')}>Open support alert</button><SupportChat orgId="org" userId="user"/></main></QueryClientProvider>);
`);
const mock={name:"support-fixture",enforce:"pre",resolveId(id){if(id==="@tanstack/react-start" || id.endsWith("/support.functions")) return "\0mock:"+id;},load(id){
 if(id==="\0mock:@tanstack/react-start") return "export const useServerFn = fn => fn;";
 if(id.startsWith("\0mock:")) return "export const readSupport=async()=>({unavailable:false,threads:[{id:'thread',subject:'Estimate help',requester_id:'user'}],messages:[{id:1,sender_id:'user',body:'Example private message',created_at:new Date().toISOString()}],agentIds:[],people:{}});export const writeSupport=async()=>({id:'thread'});";
}};
const out=resolve(root,"support-preview-dist"); await build({root,configFile:false,plugins:[mock,react(),tailwind()],resolve:{alias:{"@":resolve("src")}},build:{outDir:out,rollupOptions:{input:resolve(root,"support-preview.html")}}});
let browser;
try{

 browser=await chromium.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true});
 for(const viewport of [{width:1440,height:900},{width:320,height:568}]){
  const page=await browser.newPage({viewport});
  await page.route("https://crm-preview.test/**", async route => { const file=new URL(route.request().url()).pathname; if(!/\.(html|js|css)$/.test(file)) return route.fulfill({status:404}); await route.fulfill({path:out+file}); });
  await page.goto("https://crm-preview.test/support-preview.html");
  const trigger=page.getByRole('button',{name:'Support',exact:true});
  await trigger.click();
  const panel=page.getByRole('dialog',{name:'Support'});
  await panel.getByRole('button',{name:/Estimate help/}).waitFor();
  const bounds=await panel.boundingBox(), anchor=await trigger.boundingBox();
  assert(bounds.x >=0 && bounds.right !== 0 && bounds.x + bounds.width <= viewport.width && bounds.y>=0 && bounds.y+bounds.height<anchor.y,JSON.stringify({bounds,anchor}));
  await page.getByRole('button',{name:'Workspace action'}).click();
  await page.getByRole('button',{name:'Clicked'}).waitFor();
  assert(await panel.isVisible());
  await page.getByRole('button',{name:'Open support alert'}).click();
  await panel.getByText('Example private message').waitFor();
  await panel.getByRole('textbox',{name:'Support message'}).fill('Unsent reply');
  await panel.getByRole('button',{name:'Minimize Support'}).click();
  await panel.waitFor({state:'hidden'});
  assert(await trigger.evaluate(el=>el===document.activeElement));
  await trigger.click();
  assert.equal(await panel.getByRole('textbox',{name:'Support message'}).inputValue(),'Unsent reply');
  await trigger.click();
  await panel.waitFor({state:'hidden'});
  await trigger.click();
  await panel.getByText('Example private message').waitFor();
  await page.keyboard.press('Escape');
  await panel.waitFor({state:'hidden'});
  await page.close();
 }
 console.log('Support panel passed at desktop and 320px');
} finally { await browser?.close(); }




