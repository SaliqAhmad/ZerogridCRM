import {build}from"../../node_modules/vite/dist/node/index.js";
import react from"../../node_modules/@vitejs/plugin-react/dist/index.js";
import tailwind from"../../node_modules/@tailwindcss/vite/dist/index.mjs";
import{chromium}from"./node_modules/playwright-core/index.mjs";
import{writeFileSync}from"node:fs";
import{resolve}from"node:path";
import assert from"node:assert/strict";
const root=resolve("tmp/mobile-qa"),out=resolve(root,"dev-team-ui-dist");
const org="11111111-1111-4111-8111-111111111111",mohsin="22222222-2222-4222-8222-222222222222",patrick="33333333-3333-4333-8333-333333333333",hanan="44444444-4444-4444-8444-444444444444";
const purple="bg-purple-500/15 text-purple-700 border-purple-500/30",green="bg-emerald-500/15 text-emerald-700 border-emerald-500/30";
const members=[
 {user_id:mohsin,full_name:"Mohsin",role:"super_admin",role_name:"Super Admin",role_color:purple,is_owner:true},
 {user_id:patrick,full_name:"Patrick",role:"super_admin",role_name:"Super Admin",role_color:purple,is_owner:true},
 {user_id:hanan,full_name:"Hanan",role:"super_admin",role_name:"Dev",is_dev:true,is_owner:false},{user_id:"55555555-5555-4555-8555-555555555551",full_name:"Saliq",role:"super_admin",role_name:"Dev",is_dev:true,is_owner:false},{user_id:"55555555-5555-4555-8555-555555555552",full_name:"Sarah",role:"admin",role_name:"Admin",role_color:green,is_owner:false},
].map(m=>({...m,id:m.user_id,email:m.full_name.toLowerCase()+"@example.test",base_role:"admin",status:"active",joined_at:"2026-11-01",invited_at:"2026-11-01",can_generate_proposals:true}));
const request={id:"55555555-5555-4555-8555-555555555555",requested_by:mohsin,target_user_id:patrick,expires_at:"2099-01-01"};
writeFileSync(resolve(root,"dev-team.html"),'<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/dev-team.tsx"></script>');
writeFileSync(resolve(root,"dev-team.tsx"),`
import React from'react';import{createRoot}from'react-dom/client';import{QueryClient,QueryClientProvider}from'@tanstack/react-query';import{Route}from'@/routes/_authenticated/team';import'@/styles.css';
createRoot(document.getElementById('root')).render(<QueryClientProvider client={new QueryClient()}><div className="workspace-light"><Route.component/></div></QueryClientProvider>);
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
await build({root,configFile:false,plugins:[plugin,react(),tailwind()],resolve:{alias:{"@":resolve("src")}},build:{outDir:out,rollupOptions:{input:resolve(root,"dev-team.html")}}});
const browser=await chromium.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true});
try{
 for(const width of[390,1440]){
  const page=await browser.newPage({viewport:{width,height:900}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{const url=new URL(route.request().url());if(url.hostname!=='crm-preview.test')return route.abort();if(!/\.(html|js|css)$/.test(url.pathname))return route.fulfill({status:404});return route.fulfill({path:out+url.pathname});});
  for(const actor of['mohsin','patrick']){
   await page.goto('https://crm-preview.test/dev-team.html?'+actor);
   const adminRow=page.getByRole('row').filter({hasText:'sarah@example.test'});
   await adminRow.getByRole('combobox').waitFor();
   assert.equal(await page.getByText('Ownership approvals',{exact:true}).count(),0);
   assert.equal(await page.getByText('Co-owner',{exact:true}).count(),0);
   for(const email of['mohsin@example.test','patrick@example.test']){
    const row=page.getByRole('row').filter({hasText:email});
    assert.equal(await row.getByText('Super Admin',{exact:true}).count(),1);
    assert.equal(await row.getByRole('combobox').count(),0);
    assert.equal(await row.getByRole('button',{name:'Remove',exact:true}).count(),0);
   }
   for(const name of ['hanan@example.test','saliq@example.test']){
    const row=page.getByRole('row').filter({hasText:name});
    assert.equal(await row.getByText('Dev',{exact:true}).count(),1);
    assert.equal(await row.getByRole('combobox').count(),0);
    assert.equal(await row.getByRole('button',{name:'Remove',exact:true}).count(),0);
   }
   const select=adminRow.getByRole('combobox');
   assert.equal((await select.textContent()).trim(),'Admin');
   assert.equal(await select.locator('[data-slot="badge"]').count(),0);
   await select.click();
   await page.getByRole('option',{name:'Sales',exact:true}).waitFor();
   assert.equal(await page.getByRole('option',{name:'Admin',exact:true}).locator('[data-slot="badge"]').count(),0);
   assert.equal(await page.getByRole('option',{name:'Dev',exact:true}).count(),0); await page.keyboard.press('Escape');
   assert.deepEqual(errors,[]);
  }
  await page.close();
  console.log('PASS protected Dev and Super Admin badges and no Dev role option at '+width+'px');
 }
}finally{await browser.close();}

