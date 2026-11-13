import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { createServer } from 'vite';
Object.assign(process.env, parseEnv(readFileSync('.env','utf8')));
const url=process.env.SUPABASE_URL;
if (new URL(url).hostname !== 'tqpvesfcjtiyrvvuqpqq.supabase.co') throw new Error('Unexpected destination');
const db=createClient(url,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
const grants=await db.from('workspace_super_admins').select('org_id,user_id');
if(grants.error) throw new Error('Could not read Super Admin grants: status='+grants.status+', networkFailure='+grants.error.message.includes('fetch failed'));
const profile=await db.from('profiles').select('id,email').ilike('email','mohsin@zerogridhomes.com');
if(profile.error) throw new Error('Could not read account profile');
const user=profile.data?.[0];
if(!user) throw new Error('Mohsin profile not found in configured project');
const member=await db.from('organization_members').select('org_id,user_id,role,joined_at').eq('user_id',user.id);
if(member.error) throw new Error('Could not read membership');
const vite=await createServer({configFile:false,resolve:{alias:{'@':resolve('src')}},server:{middlewareMode:true,hmr:false},appType:'custom',logLevel:'silent'});
try {
const {getUserRoleAndPermissions}=await vite.ssrLoadModule('/src/lib/roles.server.ts');
const {canViewFinances}=await vite.ssrLoadModule('/src/lib/financial-access.server.ts');
for(const row of member.data??[]) {
 const effective=await getUserRoleAndPermissions(db,row.org_id,user.id,true);
 console.log(JSON.stringify({account:'mohsin@zerogridhomes.com',joined:!!row.joined_at,grantPresent:grants.data.some(g=>g.org_id===row.org_id&&g.user_id===user.id),resolvedRole:effective.roleId,financialAccess:await canViewFinances(db,user.id,row.org_id),catalogAccess:effective.permissions.includes('proposals.manage_catalog')}));
 const admins=await db.from('organization_members').select('user_id,role,joined_at').eq('org_id',row.org_id).eq('role','admin').not('joined_at','is',null);
 let verified=0;
 for(const other of admins.data??[]) {
  if(grants.data.some(g=>g.org_id===row.org_id&&g.user_id===other.user_id))continue;
  const access=await getUserRoleAndPermissions(db,row.org_id,other.user_id,true);
  if(await canViewFinances(db,other.user_id,row.org_id)||access.permissions.includes('proposals.manage_catalog')) throw new Error('Unexpected financial grant on ordinary Admin');
  verified++;
 }
 console.log(JSON.stringify({ordinaryAdminsChecked:verified,financialAccessDenied:true}));
 const {getOrgProposalSettings,getOrgProposals}=await vite.ssrLoadModule('/src/lib/proposals.server.ts');
 const {customerQuote,customerSettings,customerVersion}=await vite.ssrLoadModule('/src/lib/financial-access.ts');
 const {tierTotals}=await vite.ssrLoadModule('/src/lib/proposals/pricing.ts');
 const settings=await getOrgProposalSettings(db,row.org_id,true);
 const quotes=await getOrgProposals(db,row.org_id);
 const publicSettings=customerSettings(settings);
 for(const quote of quotes){
   const safe=customerQuote(quote,settings);
   for(let i=0;i<quote.tiers.length;i++){
     if(tierTotals(quote.tiers[i],settings).subtotal!==tierTotals(safe.tiers[i],publicSettings).subtotal)throw new Error('Customer price mismatch');
     if(safe.tiers[i].items.some(item=>item.unitCost!==0))throw new Error('Wholesale cost in restricted quote');
   }
 }
 const versions=await db.from('household_estimate_versions').select('payload').eq('org_id',row.org_id).limit(100);
 if(versions.error)throw new Error('Could not read estimate history for verification');
 for(const version of versions.data??[]){
   const safe=customerVersion(version);
   if(safe.payload.pricing.marginPct!==0)throw new Error('Private margin in restricted estimate');
   const items='options' in safe.payload?safe.payload.options.flatMap(option=>option.items):safe.payload.pricing.items;
   if(items.some(item=>item.unitCost!==0))throw new Error('Wholesale cost in restricted estimate');
 }
 console.log(JSON.stringify({savedProposalsChecked:quotes.length,estimateVersionsChecked:versions.data?.length??0,customerPricesPreserved:true,restrictedResponsesRedacted:true}));

}
} finally {await vite.close();}
