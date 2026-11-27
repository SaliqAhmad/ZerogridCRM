import { build } from "../../node_modules/vite/dist/node/index.js";
import react from "../../node_modules/@vitejs/plugin-react/dist/index.js";
import tailwind from "../../node_modules/@tailwindcss/vite/dist/index.mjs";
import { chromium } from "./node_modules/playwright-core/index.mjs";
import { writeFileSync,readFileSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const root=resolve("tmp/mobile-qa");
writeFileSync(resolve(root,"room-history-preview.html"),'<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/room-history-preview.tsx"></script>');

writeFileSync(resolve(root,"room-history-preview.tsx"),`
import React from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ChatWorkspace } from '@/components/app/chat';
import '@/styles.css';
createRoot(document.getElementById('root')).render(<QueryClientProvider client={new QueryClient()}><main className="workspace-light h-[100dvh]"><ChatWorkspace orgId="org" userId="user"/></main></QueryClientProvider>);
`);
const mock={name:"chat-fixture",enforce:"pre",resolveId(id){if(id==="@tanstack/react-start" || /\/(chat\.functions|workspace|profile-avatar)(\.tsx?)?$/.test(id))return "\0mock:"+id;},load(id){
 if(id==="\0mock:@tanstack/react-start") return "export const useServerFn=fn=>fn;";
 if(/\/workspace(\.tsx?)?$/.test(id))return "export const CircularLoader=({message})=>message;export const EmptyState=({title})=>title;";
 if(/\/profile-avatar(\.tsx?)?$/.test(id))return "export const ProfileAvatar=()=>null;";
 if(id.startsWith("\0mock:"))return `
 export const loadChatWorkspace=async()=>({rooms:[],people:[],unavailable:false});
 export const createChatRoom=()=>{},deleteChatMessage=()=>{},editChatMessage=()=>{},manageChatRoom=()=>{},sendChatMessage=()=>{};
 export const listChatMessages=async({data})=>{
  (window.chatRequests??=[]).push(data.before);
  const max=(data.before??81)-1;
  return {messages:Array.from({length:Math.min(40,max)},(_,i)=>({id:max-i,authorId:'other',authorName:'Teammate',authorAvatarPath:null,body:'Message '+(max-i),createdAt:new Date(2026,10,18,10,0).toISOString(),mentions:[],editedAt:null,deletedAt:null})),nextBefore:max>40?max-39:null,unavailable:false,canManageMessages:true};
 };
 `;
}};
const out=resolve(root,"room-history-preview-dist"); await build({root,configFile:false,plugins:[mock,react(),tailwind()],resolve:{alias:{"@":resolve("src")}},build:{outDir:out,rollupOptions:{input:resolve(root,"room-history-preview.html")}}});

const browser=await chromium.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true});
try{
 const page=await browser.newPage({viewport:{width:390,height:844}});
 await page.route("https://crm-preview.test/**",async route=>{
  const file=new URL(route.request().url()).pathname;
  if(!/\.(html|js|css)$/.test(file))return route.fulfill({status:404});
  await route.fulfill({path:out+file});
 });
 await page.goto("https://crm-preview.test/room-history-preview.html");
 await page.getByText("Message 80",{exact:true}).waitFor({timeout:8000});
 assert.equal(await page.locator("article").count(),40);
 await page.getByRole("button",{name:"Load earlier messages"}).click();
 await page.getByText("Message 1",{exact:true}).waitFor();
 assert.equal(await page.locator("article").count(),80);
 const before=(await page.evaluate(()=>window.chatRequests.length));
 await new Promise(resolve=>setTimeout(resolve,5200));
 assert.equal(await page.evaluate(()=>window.chatRequests.length),before);
 await page.getByRole("button",{name:"Back to latest"}).click();
 await page.getByRole("button",{name:"Back to latest"}).waitFor({state:"hidden"});
 assert.equal(await page.locator("article").count(),40);
 assert.equal(await page.evaluate(()=>window.chatRequests.at(-1)),null);
 console.log("Chat loaded 40 recent messages, paused polling in older history, and returned to latest");
}finally{await browser.close();}
