import {build}from"../../node_modules/vite/dist/node/index.js";
import react from"../../node_modules/@vitejs/plugin-react/dist/index.js";
import tailwind from"../../node_modules/@tailwindcss/vite/dist/index.mjs";
import{chromium}from"./node_modules/playwright-core/index.mjs";
import{writeFileSync}from"node:fs";
import{resolve}from"node:path";
import assert from"node:assert/strict";
const root=resolve("tmp/mobile-qa"),out=resolve(root,"coowner-ui-dist");
const org="11111111-1111-4111-8111-111111111111",mohsin="22222222-2222-4222-8222-222222222222",patrick="33333333-3333-4333-8333-333333333333",hanan="44444444-4444-4444-8444-444444444444";
const purple="bg-purple-500/15 text-purple-700 border-purple-500/30",green="bg-emerald-500/15 text-emerald-700 border-emerald-500/30";
const members=[
 {user_id:mohsin,full_name:"Mohsin",role:"super_admin",role_name:"Super Admin",role_color:purple,is_owner:true},
 {user_id:patrick,full_name:"Patrick",role:"super_admin",role_name:"Super Admin",role_color:purple,is_owner:true},
 {user_id:hanan,full_name:"Hanan",role:"admin",role_name:"Admin",role_color:green,is_owner:false},
].map(m=>({...m,id:m.user_id,email:m.full_name.toLowerCase()+"@example.test",base_role:"admin",status:"active",joined_at:"2026-11-01",invited_at:"2026-11-01",can_generate_proposals:true}));
const request={id:"55555555-5555-4555-8555-555555555555",requested_by:mohsin,target_user_id:patrick,expires_at:"2099-01-01"};
writeFileSync(resolve(root,"coowner.html"),'<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/coowner.tsx"></script>');
writeFileSync(resolve(root,"coowner.tsx"),`
import React from'react';import{createRoot}from'react-dom/client';import{QueryClient,QueryClientProvider}from'@tanstack/react-query';import{Route}from'@/routes/_authenticated/team';import'@/styles.css';
import{ExplorerFuelFilters}from'@/components/app/explorer-fuel-filters';import{IncomeQualification}from'@/components/app/income-qualification';
createRoot(document.getElementById('root')).render(<QueryClientProvider client={new QueryClient()}><div className="workspace-light"><Route.component/><ExplorerFuelFilters category="all" fuels={[]} owner="all" stage="all" management canViewLeads owners={[]} onCategory={()=>{}} onFuels={()=>{}} onOwner={()=>{}} onStage={()=>{}}/><IncomeQualification zip="01824" town="Chelmsford"/></div></QueryClientProvider>);
`);
const mocks={
 "@tanstack/react-start":"export const useServerFn=fn=>fn;",
 "@tanstack/react-router":"export const createFileRoute=()=>options=>options;",
 "@/components/app/workspace":`import React from'react';export const useWorkspace=()=>({activeOrg:{org_id:'${org}',name:'ZeroGrid',custom_role:'super_admin'},session:{userId:location.search.includes('patrick')?'${patrick}':'${mohsin}'},isAdmin:true,hasPermission:()=>true,permissions:[]});export const PageHeader=({title,action})=>React.createElement('header',{},React.createElement('h1',{},title),action);export const ListSkeleton=()=>React.createElement('p',{},'Loading');`,
 "@/lib/roles.functions":`export const listRoles=async()=>[{id:'admin',name:'Admin',baseRole:'admin',color:'${green}',permissions:[]},{id:'sales',name:'Sales',baseRole:'sales',permissions:[]}];`,
 "@/lib/support.functions":"export const readSupport=async()=>({agentIds:[],unavailable:false});export const changeSupportAgent=async()=>{};",
 "@/lib/proposals.functions":"export const setUserProposalAccess=async()=>{};",
 "@/integrations/supabase/client":"export const supabase={storage:{from:()=>({getPublicUrl:()=>({data:{publicUrl:''}})})}};",
 "@/lib/team.functions":`
   export const listMembers=async()=>${JSON.stringify(members)}.map(m=>window.approved&&m.user_id==='${patrick}'?{...m,is_owner:false,role:'admin',role_name:'Admin',role_color:'${green}'}:m);
   export const getMemberRemovalPreview=async()=>({});
   export const removeMember=async()=>({ok:true});
   export const inviteMember=async()=>{};export const resendInvite=async()=>{};export const revokeInvite=async()=>{};export const updateMemberRole=async()=>{};
 `,
 "@/lib/coownership.functions":`
   export const getOwnershipRequests=async()=>({unavailable:false,requests:window.pendingRequests??(location.search.includes('patrick')?[${JSON.stringify(request)}]:[])});
   export const requestOwnershipStepdown=async({data})=>{window.requested=data;window.pendingRequests=[${JSON.stringify(request)}];return {ok:true}};
   export const respondOwnershipStepdown=async({data})=>{window.response=data;window.pendingRequests=[];if(data.decision==='approve')window.approved=true;return {ok:true}};
 `,
};
const plugin={name:"coowner-fixture",enforce:"pre",resolveId(id){const key=Object.keys(mocks).find(key=>key===id||(key.startsWith("@/")&&id.replaceAll("\\","/").replace(/\.tsx?$/,"").endsWith("/src/"+key.slice(2))));if(key)return"\0mock:"+key;},load(id){if(id.startsWith("\0mock:"))return mocks[id.slice(6)];}};
await build({root,configFile:false,plugins:[plugin,react(),tailwind()],resolve:{alias:{"@":resolve("src")}},build:{outDir:out,rollupOptions:{input:resolve(root,"coowner.html")}}});
const browser=await chromium.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true});
try {
  for (const isMobile of [false, true]) {
    const page = await browser.newPage({viewport:{width:isMobile?390:1440,height:900},hasTouch:isMobile,isMobile});
    page.setDefaultTimeout(5000); const errors=[];
    page.on('pageerror', error=>errors.push(error.message));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      return url.hostname === 'crm-preview.test' ? route.fulfill({path:out+url.pathname}) : route.abort();
    });
    await page.goto('https://crm-preview.test/coowner.html');
    for (const label of ['Support access','Proposal Tool']) {
      console.log('checking',label,isMobile); const button = page.getByRole('button',{name:'About '+label,exact:true});
      if (isMobile) {
        await button.tap();
      } else {
        const before = await button.evaluate(el => getComputedStyle(el).backgroundColor); await button.hover(); assert.equal(before, 'rgba(0, 0, 0, 0)'); assert.equal(await button.evaluate(el => getComputedStyle(el).backgroundColor), before);
        await page.getByRole('tooltip').waitFor();
        await page.mouse.move(8,125); await page.mouse.move(9,135); await page.mouse.move(10,145);
        await page.keyboard.press('Escape'); await page.getByRole('tooltip').waitFor({state:'hidden'});
        await button.focus();
        await page.getByRole('tooltip').waitFor();
        await page.keyboard.press('Enter');
      }
      const panel = page.getByRole('dialog',{name:label,exact:true});
      await panel.waitFor();
      assert.match(await panel.textContent(),label==='Support access'?/private support requests/:/create customer proposals/);
      if (isMobile) await page.getByRole('heading',{name:'Team',exact:true}).tap();
      else await page.keyboard.press('Escape');
      await panel.waitFor({state:'hidden'});
    }
    await page.getByRole('button',{name:'Filters',exact:true}).click();
    const filters = page.getByRole('dialog',{name:'Property filters',exact:true});
    await filters.waitFor();
    const stage = filters.getByRole('button',{name:'About CRM stage',exact:true});
    if (isMobile) await stage.tap();
    else { await stage.hover(); await page.getByRole('tooltip').waitFor(); await stage.click(); }
    const stageHelp = page.getByRole('dialog',{name:'CRM stage',exact:true});
    await stageHelp.waitFor();
    assert.match(await stageHelp.textContent(), /sales pipeline/);
    await page.keyboard.press('Escape');
    await stageHelp.waitFor({state:'hidden'});
    await filters.waitFor();
    await filters.getByRole('button',{name:'Close filters'}).click();
    const screening = page.getByRole('button',{name:'About Income & ZIP screening',exact:true});
    if (isMobile) await screening.tap();
    else await screening.click();
    await page.getByRole('dialog',{name:'Income & ZIP screening'}).waitFor();
    assert.deepEqual(errors,[]);
    await page.close();
    console.log('PASS contextual help on '+(isMobile?'mobile touch':'desktop hover and keyboard'));
  }
} finally {await browser.close();}
