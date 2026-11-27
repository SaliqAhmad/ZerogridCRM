import { build } from "../../node_modules/vite/dist/node/index.js";
import react from "../../node_modules/@vitejs/plugin-react/dist/index.js";
import tailwind from "../../node_modules/@tailwindcss/vite/dist/index.mjs";
import { chromium } from "./node_modules/playwright-core/index.mjs";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const root=resolve("tmp/mobile-qa"),out=resolve(root,"estimate-layout-dist");
writeFileSync(resolve(root,"estimate-layout.html"),'<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/estimate-layout.tsx"></script>');
writeFileSync(resolve(root,"estimate-layout.tsx"),`
import React from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AutomaticEvaluation } from '@/components/app/automatic-evaluation';
import '@/styles.css'; import { EvaluationActions } from '@/components/app/evaluation-actions';
const parcel={properties:{objectId:1,key:'parcel',useDescription:'Single Family Residential',residentialArea:2426,yearBuilt:1790,propertyId:'72_308_6'}};
window.fixtureVersion={id:'v1',version:1,household_id:'estimate',created_at:'2026-11-16T12:00:00Z',author:'Sales',payload:{property:parcel,kind:'manual'}};
createRoot(document.getElementById('root')).render(<QueryClientProvider client={new QueryClient()}><main className="workspace-light min-h-screen bg-background p-4"><EvaluationActions orgId="org" id="estimate" kind="household" recordedOwner="Recorded Owner"/><AutomaticEvaluation orgId="org" parcel={parcel} householdId="estimate" canGenerate={false} onSaved={()=>{}} parcelMatch={null} sourceRecords={<details><summary>Assessor details &amp; source record</summary></details>}/></main></QueryClientProvider>);
`);
const mocks={
 "@tanstack/react-start":"export const useServerFn = fn => fn;",
 "@/lib/automatic-evaluation.functions":"export const generateAutomaticEvaluation=()=>{}; export const getAutomaticEvaluationHistory=async()=>({latest:window.fixtureVersion,versions:[window.fixtureVersion],total:1}); export const getAutomaticEvaluationBrand=async()=>({}); export const selectEstimateOption=()=>{};",
 "./household-estimates":"export const VersionOverview=()=> 'Saved estimate preview';",
 "@/lib/household-estimates":"export const isManualEstimate=()=>true;",
 "./workspace":"export const useWorkspace=()=>({hasPermission:()=>true,isAdmin:true});",
 "./leads-ui":"export const OwnerSelect=()=>null;",
 "@tanstack/react-router":"export const useNavigate=()=>()=>{}; export const Link=()=>null;",
 "@/lib/workflow.functions":"export const getWorkflowSettings=async()=>({});",
 "@/lib/evaluation-actions.functions":"export const getEvaluationActions=async()=>({inquiry:false,archived:false,needsUnit:false,assignedTo:'agent'}); export const archiveEvaluation=()=>{}; export const deleteArchivedEvaluation=()=>{}; export const moveEvaluationToLeads=()=>{};",
 "./income-qualification":"export const IncomeQualification=()=>null;",
 "@/lib/evaluation-pdf":"export const downloadEvaluationPdf=()=>{};"
};
const mock={name:"estimate-fixture",enforce:"pre",resolveId(id,importer){if(id.startsWith("./") && !importer?.replaceAll("\\","/").includes("/components/app/"))return;const key=Object.keys(mocks).find(key=>key===id || (key.startsWith("@/") && id.replaceAll("\\","/").replace(/\.tsx?$/,"").endsWith("/src/"+key.slice(2)))); if(key)return "\0mock:"+key;},load(id){if(id.startsWith("\0mock:"))return mocks[id.slice(6)];}};
await build({root,configFile:false,plugins:[mock,react(),tailwind()],resolve:{alias:{"@":resolve("src")}},build:{outDir:out,rollupOptions:{input:resolve(root,"estimate-layout.html")}}});
const browser=await chromium.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true});
try{
 for(const width of [1440,320]){
  const page=await browser.newPage({viewport:{width,height:900}});
  await page.route("https://crm-preview.test/**", async route => { const file=new URL(route.request().url()).pathname; if(!/\.(html|js|css)$/.test(file)) return route.fulfill({status:404}); await route.fulfill({path:out+file}); });
  await page.goto("https://crm-preview.test/estimate-layout.html");
  const primary=page.getByRole('region',{name:'Heating estimate'});
  const sidebar=page.getByRole('complementary',{name:'Property and source records'});
  await primary.getByText('Saved estimate preview').waitFor({timeout:10000});
  await sidebar.getByText('2,426 sq ft').waitFor();
  assert.equal(await page.getByRole('heading',{name:'Property at a glance'}).count(),1);
  assert(await sidebar.getByText('72_308_6').isVisible());
  const left=await primary.boundingBox(),right=await sidebar.boundingBox();
  if(width===1440) assert(right.x>left.x+left.width && right.y===left.y);
  else assert(right.y+right.height<left.y && left.x+left.width<=width);
  const move=page.getByRole('button',{name:'Move to Leads',exact:true});
  await move.click();
  const name=page.getByRole('textbox',{name:'Contact name'});
  assert.equal(await name.inputValue(),'Recorded Owner');
  await name.fill('');
  assert.equal(await name.inputValue(),'');
  await page.keyboard.press('Escape');
  await name.waitFor({state:'hidden'});
  await move.click();
  assert.equal(await name.inputValue(),'Recorded Owner');
  await page.close();
 }
 console.log("Estimate layout passed at desktop and 320px");
} finally {await browser.close();}



