import { build } from "../../node_modules/vite/dist/node/index.js";
import react from "../../node_modules/@vitejs/plugin-react/dist/index.js";
import tailwind from "../../node_modules/@tailwindcss/vite/dist/index.mjs";
import { chromium } from "./node_modules/playwright-core/index.mjs";
import { writeFileSync,readFileSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const root=resolve("tmp/mobile-qa");
writeFileSync(resolve(root,"lead-address-preview.html"),'<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/lead-address-preview.tsx"></script>');

writeFileSync(resolve(root,"lead-address-preview.tsx"),`
import React from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ParcelAddressSearch } from '@/components/app/parcel-address-search';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import '@/styles.css';
function App(){
 const [value,setValue]=React.useState('');
 const [picked,setPicked]=React.useState('');
 return <Dialog><DialogTrigger>New lead</DialogTrigger><DialogContent>
 <DialogTitle>New lead</DialogTitle><DialogDescription>Start with the property address.</DialogDescription>
 <label htmlFor="parcel-search">Property address</label><ParcelAddressSearch inline orgId="org" value={value} onChange={setValue} onPick={item=>setPicked(item.text)}/>
 <button type="button">Enter address manually</button><output>{picked}</output>
 </DialogContent></Dialog>;
}
createRoot(document.getElementById('root')).render(<QueryClientProvider client={new QueryClient()}><App/></QueryClientProvider>);
`);
const mock={name:"address-fixture",enforce:"pre",resolveId(id){if(id==="@tanstack/react-start" || /\/parcels\.functions(\.ts)?$/.test(id)) return "\0mock:"+id;},load(id){
 if(id==="\0mock:@tanstack/react-start") return "export const useServerFn = fn => fn;";
 if(id.startsWith("\0mock:")) return "export const suggestParcelAddresses=async()=>Array.from({length:12},(_,i)=>({text:(i+1)+' Example St, Lowell, MA',magicKey:String(i)}));";
}};
const out=resolve(root,"lead-address-preview-dist"); await build({root,configFile:false,plugins:[mock,react(),tailwind()],resolve:{alias:{"@":resolve("src")}},build:{outDir:out,rollupOptions:{input:resolve(root,"lead-address-preview.html")}}});

const browser=await chromium.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true});
try{
 for(const viewport of [{width:1440,height:900},{width:320,height:568}]){
  const page=await browser.newPage({viewport});
  await page.route("https://crm-preview.test/**",async route=>{
   const file=new URL(route.request().url()).pathname;
   if(!/\.(html|js|css)$/.test(file))return route.fulfill({status:404});
   await route.fulfill({path:out+file});
  });
  await page.goto("https://crm-preview.test/lead-address-preview.html");
  await page.getByRole("button",{name:"New lead"}).click();
  const input=page.getByRole("combobox",{name:"Property address"});
  await input.fill("Example St");
  const results=page.getByRole("listbox");
  await results.getByRole("option").first().waitFor();
  const bounds=await results.boundingBox();
  const manual=await page.getByRole("button",{name:"Enter address manually"}).boundingBox();
  assert(bounds.y+bounds.height<manual.y && manual.y+manual.height<=viewport.height);
  for(let i=0;i<12;i++)await input.press("ArrowDown");
  assert(await results.evaluate(el=>el.scrollTop)>0);
  await input.press("Enter");
  await page.getByText("12 Example St, Lowell, MA",{exact:true}).waitFor();
  await page.close();
 }
 console.log("Inline address suggestions passed on desktop and 320px mobile");
}finally{await browser.close();}
