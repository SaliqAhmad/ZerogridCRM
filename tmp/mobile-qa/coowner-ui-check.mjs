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
 {user_id:mohsin,full_name:"Mohsin",role:"super_admin",role_name:"Co-owner",role_color:purple,is_owner:true},
 {user_id:patrick,full_name:"Patrick",role:"super_admin",role_name:"Co-owner",role_color:purple,is_owner:true},
 {user_id:hanan,full_name:"Hanan",role:"admin",role_name:"Admin",role_color:green,is_owner:false},
].map(m=>({...m,id:m.user_id,email:m.full_name.toLowerCase()+"@example.test",base_role:"admin",status:"active",joined_at:"2026-11-01",invited_at:"2026-11-01",can_generate_proposals:true}));
const request={id:"55555555-5555-4555-8555-555555555555",requested_by:mohsin,target_user_id:patrick,expires_at:"2099-01-01"};
writeFileSync(resolve(root,"coowner.html"),'<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/coowner.tsx"></script>');
writeFileSync(resolve(root,"coowner.tsx"),`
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
await build({root,configFile:false,plugins:[plugin,react(),tailwind()],resolve:{alias:{"@":resolve("src")}},build:{outDir:out,rollupOptions:{input:resolve(root,"coowner.html")}}});
const browser=await chromium.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true});
try{
 for(const width of[390,1440]){
  const page=await browser.newPage({viewport:{width,height:900}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{const url=new URL(route.request().url());if(url.hostname!=='crm-preview.test')return route.abort();if(!/\.(html|js|css)$/.test(url.pathname))return route.fulfill({status:404});return route.fulfill({path:out+url.pathname});});
  await page.goto('https://crm-preview.test/coowner.html');
  const patrickRow=page.getByRole('row').filter({hasText:'patrick@example.test'});
  await patrickRow.getByText('Co-owner',{exact:true}).waitFor();
  assert.equal(await patrickRow.getByRole('combobox').count(),0);
  assert.equal(await patrickRow.getByRole('button',{name:'Remove',exact:true}).count(),0);
  const adminRow=page.getByRole('row').filter({hasText:'hanan@example.test'});
  await adminRow.getByRole('combobox').waitFor();
  const color=await adminRow.getByRole('combobox').getByText('Admin',{exact:true}).evaluate(el=>getComputedStyle(el).backgroundColor);
  assert.notEqual(color,'rgba(0, 0, 0, 0)');
  await page.getByRole('button',{name:'Request Patrick to step down',exact:true}).click();
  const confirm=page.getByRole('alertdialog');
  await confirm.getByRole('button',{name:'Send approval request'}).click();
  await confirm.waitFor({state:'hidden'});
  await page.getByRole('button',{name:'Cancel request',exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Review and approve',exact:true}).count(),0);
  await page.getByRole('button',{name:'Cancel request',exact:true}).click();
  await page.goto('https://crm-preview.test/coowner.html?patrick');
  await page.getByRole('button',{name:'Review and approve',exact:true}).click();
  await confirm.getByRole('heading',{name:'Step down as co-owner?'}).waitFor();
  assert.equal(await page.evaluate(()=>window.response),undefined);
  await confirm.getByRole('button',{name:'Approve and become Admin'}).click();
  await confirm.waitFor({state:'hidden'});
  await patrickRow.getByText('Admin',{exact:true}).waitFor();
  await page.waitForFunction(({color})=>{
    const row=[...document.querySelectorAll('tr')].find(row=>row.textContent.includes('patrick@example.test'));
    const badge=[...row.querySelectorAll('div,span')].find(el=>el.textContent==='Admin'&&el.className.includes('rounded'));
    return badge&&getComputedStyle(badge).backgroundColor===color;
  },{color});
  assert.deepEqual(await page.evaluate(()=>window.response),{orgId:org,requestId:request.id,decision:'approve'});
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('PASS protected Co-owner roles, approval confirmation, requester restrictions, and consistent editable/read-only Admin badges at '+width+'px');
 }
}finally{await browser.close();}
