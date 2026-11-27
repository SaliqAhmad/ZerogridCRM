import {build} from "../../node_modules/vite/dist/node/index.js";
import react from "../../node_modules/@vitejs/plugin-react/dist/index.js";
import tailwind from "../../node_modules/@tailwindcss/vite/dist/index.mjs";
import {chromium} from "./node_modules/playwright-core/index.mjs";
import {readFileSync,writeFileSync} from "node:fs";
import {resolve} from "node:path";
import assert from "node:assert/strict";
const root=resolve("tmp/mobile-qa"),out=resolve(root,"member-removal-dist");
const org="11111111-1111-4111-8111-111111111111",actor="22222222-2222-4222-8222-222222222222",target="33333333-3333-4333-8333-333333333333",replacement="44444444-4444-4444-8444-444444444444";
const members=[
 {user_id:actor,full_name:"Admin",email:"admin@example.test",role:"super_admin",is_owner:true,base_role:"admin"},
 {user_id:target,full_name:"Departing Sales",email:"sales@example.test",role:"sales",is_owner:false,base_role:"sales"},
 {user_id:replacement,full_name:"Replacement Sales",email:"replacement@example.test",role:"sales",is_owner:false,base_role:"sales"},
].map(m=>({...m,id:m.user_id,role_name:m.role,joined_at:"2026-11-01",invited_at:"2026-11-01",status:"active",can_generate_proposals:true}));
const preview={leadCount:2,preleadCount:1,taskCount:2,openTaskCount:1,revision:"a".repeat(32),
 leads:[{id:actor,name:"Household A",isPrelead:true,archived:false},{id:replacement,name:"Household B",isPrelead:false,archived:true}],
 tasks:[{id:actor,title:"Call household",status:"open"},{id:replacement,title:"Completed visit",status:"done"}],
 replacements:[{userId:replacement,name:"Replacement Sales"}]};
writeFileSync(resolve(root,"member-removal.html"),'<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/member-removal.tsx"></script>');
writeFileSync(resolve(root,"member-removal.tsx"),`
import React from 'react';import{createRoot}from'react-dom/client';import{QueryClient,QueryClientProvider}from'@tanstack/react-query';
import{Route}from'@/routes/_authenticated/team';import'@/styles.css';
createRoot(document.getElementById('root')).render(<QueryClientProvider client={new QueryClient()}><div className="workspace-light"><Route.component/></div></QueryClientProvider>);
`);
const mocks={
 "@tanstack/react-start":"export const useServerFn=fn=>fn;",
 "@tanstack/react-router":"export const createFileRoute=()=>options=>options;",
 "@/components/app/workspace":`import React from 'react';export const useWorkspace=()=>({activeOrg:{org_id:'${org}',name:'ZeroGrid',custom_role:'super_admin'},session:{userId:'${actor}'},isAdmin:true,hasPermission:()=>true,permissions:[]});export const PageHeader=({title,action})=>React.createElement('header',{},React.createElement('h1',{},title),action);export const ListSkeleton=()=>React.createElement('p',{},'Loading');`,
 "@/lib/roles.functions":"export const listRoles=async()=>[];",
 "@/lib/support.functions":"export const readSupport=async()=>({agentIds:[],unavailable:false});export const changeSupportAgent=async()=>{};",
 "@/lib/proposals.functions":"export const setUserProposalAccess=async()=>{};",
 "@/integrations/supabase/client":"export const supabase={storage:{from:()=>({getPublicUrl:()=>({data:{publicUrl:''}})})}};",
 "@/lib/team.functions":`
   export const listMembers=async()=>${JSON.stringify(members)};
   export const getMemberRemovalPreview=async()=>{window.previews=(window.previews??0)+1;await new Promise(r=>setTimeout(r,100));if(window.unavailable)throw Error('Member removal is unavailable until migration 0043 is applied.');return ${JSON.stringify(preview)};};
   export const removeMember=async({data})=>{window.attempts=(window.attempts??0)+1;window.removal=data;if(window.stale)throw Error('Assignments changed. Refresh the removal preview.');return {ok:true};};
   export const inviteMember=async()=>{};export const resendInvite=async()=>{};export const revokeInvite=async()=>{};export const updateMemberRole=async()=>{};
 `,
};
const plugin={name:"member-removal-fixture",enforce:"pre",resolveId(id){const key=Object.keys(mocks).find(key=>key===id||(key.startsWith("@/")&&id.replaceAll("\\","/").replace(/\.tsx?$/,"").endsWith("/src/"+key.slice(2))));if(key)return "\0mock:"+key;},load(id){if(id.startsWith("\0mock:"))return mocks[id.slice(6)];}};
await build({root,configFile:false,plugins:[plugin,react(),tailwind()],resolve:{alias:{"@":resolve("src")}},build:{outDir:out,rollupOptions:{input:resolve(root,"member-removal.html")}}});
const browser=await chromium.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true});
try{
 for(const width of [390,1440]){
  const page=await browser.newPage({viewport:{width,height:844}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',async route=>{const url=new URL(route.request().url());if(url.hostname!=='crm-preview.test')return route.abort();if(!/\.(html|js|css)$/.test(url.pathname))return route.fulfill({status:404});return route.fulfill({path:out+url.pathname});});
  await page.goto('https://crm-preview.test/member-removal.html');
  const row=page.getByRole('row').filter({hasText:'sales@example.test'}).filter({hasText:'Departing Sales'});
  await row.getByRole('button',{name:'Remove',exact:true}).click();
  const dialog=page.getByRole('alertdialog');
  const submit=dialog.getByRole('button',{name:'Transfer work and remove'});
  await submit.waitFor();
  assert(await submit.isDisabled());
  await dialog.locator('summary').filter({hasText:'Affected Pre-Leads and Leads'}).click();
  await dialog.getByText('Household B',{exact:false}).waitFor();
  await dialog.locator('summary').filter({hasText:'Affected tasks'}).click();
  await dialog.getByText('Completed visit',{exact:false}).waitFor();
  await dialog.getByRole('combobox',{name:'Transfer assigned work to'}).click();
  await page.getByRole('option',{name:'Replacement Sales'}).click();
  assert(await submit.isEnabled());
  await page.evaluate(()=>{window.stale=true});
  await submit.click();
  await dialog.getByRole('alert').filter({hasText:'Assignments changed'}).waitFor();
  assert(await dialog.isVisible());
  await page.waitForFunction(()=>window.previews>=2);
  await page.evaluate(()=>{window.stale=false});
  await submit.click();
  await dialog.waitFor({state:'hidden'});
  assert.deepEqual(await page.evaluate(()=>window.removal),{orgId:org,memberUserId:target,revision:"a".repeat(32),replacementUserId:replacement});
  await page.evaluate(()=>{window.unavailable=true});
  await row.getByRole('button',{name:'Remove',exact:true}).click();
  await dialog.getByRole('alert').filter({hasText:'migration 0043'}).waitFor();
  assert(await submit.isDisabled());
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('PASS removal preview, required replacement, stale preview recovery and migration fallback at '+width+'px');
 }
}finally{await browser.close();}
