import {build} from "../../node_modules/vite/dist/node/index.js";
import react from "../../node_modules/@vitejs/plugin-react/dist/index.js";
import tailwind from "../../node_modules/@tailwindcss/vite/dist/index.mjs";
import {chromium} from "./node_modules/playwright-core/index.mjs";
import {readFileSync,writeFileSync} from "node:fs";
import {resolve,basename} from "node:path";
import assert from "node:assert/strict";
const root=resolve("tmp/mobile-qa"),out=resolve(root,"sales-visibility-dist");
writeFileSync(resolve(root,"sales-visibility.html"),'<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/sales-visibility.tsx"></script>');
writeFileSync(resolve(root,"sales-visibility.tsx"),`
import React from 'react';import{createRoot}from'react-dom/client';import{QueryClient,QueryClientProvider}from'@tanstack/react-query';
import{Route as Team}from'@/routes/_authenticated/team';import{Route as Keys}from'@/routes/_authenticated/api-keys';
import{WorkspaceNavigation}from'@/components/app/workspace-navigation';
import{OwnerSelect}from'@/components/app/leads-ui';import{DEFAULT_ROLES,resolveOrgRoles,ALL_PERMISSIONS,hasPermission}from'@/lib/permissions';
import'@/styles.css';
const sales=resolveOrgRoles([{...DEFAULT_ROLES.find(r=>r.id==='sales'),permissions:ALL_PERMISSIONS}]).find(r=>r.id==='sales');
const activeOrg={org_id:'org',name:'ZeroGrid',role:'sales',custom_role:'sales'};
const session={userId:'sales-user',email:'sales@example.test',fullName:'Sales',memberships:[activeOrg]};
function App(){const[owner,setOwner]=React.useState('');return <div className="workspace-light"><WorkspaceNavigation session={session} activeOrg={activeOrg} isAdmin={false} hasPermission={p=>hasPermission(sales,p)} pathname="/team" collapsed={false} mobile={false} inboxCount={0} taskCount={0} unreadTaskCount={0} onNavigate={()=>{}} onSignOut={async()=>{}}/><main><Team.component/><Keys.component/><label htmlFor="test-owner">Lead owner</label><OwnerSelect orgId="org" id="test-owner" value={owner} onChange={setOwner}/></main></div>};
createRoot(document.getElementById('root')).render(<QueryClientProvider client={new QueryClient()}><App/></QueryClientProvider>);
`);
const mocks={
 "@tanstack/react-start":"export const useServerFn=fn=>fn;",
 "@tanstack/react-router":`import React from 'react';export const createFileRoute=()=>options=>options;export const Link=({to,activeProps,inactiveProps,params,search,...props})=>React.createElement('a',{...props,href:to});export const useNavigate=()=>()=>{};`,
 "@/components/app/workspace":`import React from'react';export const useWorkspace=()=>({activeOrg:{org_id:'org',name:'ZeroGrid',role:'sales',custom_role:'sales'},isAdmin:false,session:{userId:'sales-user'},permissions:['leads.view','leads.edit'],hasPermission:p=>['leads.view','leads.edit'].includes(p)});export const PageHeader=({title})=>React.createElement('h1',{},title);export const EmptyState=({title})=>React.createElement('h2',{},title);export const ListSkeleton=()=>React.createElement('p',{},'Loading');`,
 "@/integrations/supabase/client":"export const supabase={storage:{from:()=>({getPublicUrl:()=>({data:{publicUrl:''}})})}};",
};
mocks["./workspace"]=mocks["@/components/app/workspace"];
const plugin={name:"sales-fixture",enforce:"pre",resolveId(id){const key=Object.keys(mocks).find(key=>key===id||(key.startsWith("@/")&&id.replaceAll("\\","/").replace(/\.tsx?$/,"").endsWith("/src/"+key.slice(2))));if(key)return "\0mock:"+key;if(id.endsWith('.functions'))return "\0fn:"+id;},load(id){if(id.startsWith("\0mock:"))return mocks[id.slice(6)];if(id.startsWith("\0fn:")){
 const path=resolve('src/lib',basename(id)+'.ts');
 return [...readFileSync(path,'utf8').matchAll(/export (?:const|async function|function) (\w+)/g)].map(([,name])=>{
  if(name==='listAssignableMembers')return `export const listAssignableMembers=async()=>[{user_id:'assignee',status:'active',joined_at:'2026-11-01',full_name:'Available Salesperson',email:'available@example.test',role:'sales',permissions:['leads.edit']}];`;
  if(name==='listMembers'||name==='listApiKeys')return `export const ${name}=async()=>{window.managementRequests=(window.managementRequests??0)+1;throw Error('Unexpected management lookup')};`;
  return `export const ${name}=async()=>[];`;
 }).join('\n');
}}};
await build({root,configFile:false,plugins:[plugin,react(),tailwind()],resolve:{alias:{"@":resolve("src")}},build:{outDir:out,rollupOptions:{input:resolve(root,"sales-visibility.html")}}});
const browser=await chromium.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true});
try{
 for(const width of [390,1440]){
  const page=await browser.newPage({viewport:{width,height:900}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{const url=new URL(route.request().url());if(url.hostname!=='crm-preview.test')return route.abort();if(!/\.(html|js|css)$/.test(url.pathname))return route.fulfill({status:404});return route.fulfill({path:out+url.pathname});});
  await page.goto('https://crm-preview.test/sales-visibility.html');
  await page.getByText('Team access restricted',{exact:true}).waitFor();
  await page.getByText('Admins only',{exact:true}).waitFor();
  assert.equal(await page.getByRole('link',{name:'Team',exact:true}).count(),0);
  assert.equal(await page.getByRole('link',{name:'API Keys',exact:true}).count(),0);
  await page.getByRole('combobox',{name:'Lead owner'}).click();
  await page.getByRole('option',{name:'Available Salesperson',exact:true}).click();
  assert.equal(await page.evaluate(()=>window.managementRequests??0),0);
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('PASS Sales navigation hides Team/API Keys, direct pages deny access, and assignee selection works at '+width+'px');
 }
}finally{await browser.close();}
