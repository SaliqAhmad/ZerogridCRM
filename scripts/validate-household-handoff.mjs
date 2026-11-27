// Extend the existing RLS fixture with the actual additive handoff/team SQL.
import { readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const base = readFileSync("scripts/validate-household-sales.mjs", "utf8").replace(
  "../tmp/household-sql-check/",
  "./household-sql-check/",
);
const extra = String.raw`
await db.exec("reset role;select set_config('request.role','service_role',false)");
await db.query("update organizations set status='active' where id=$1",[org]);
await db.exec(\`create type public.lead_status as enum ('new','qualified','quoted','won','lost');
alter table leads alter column status type public.lead_status using status::public.lead_status;
alter table leads add column estimated_value numeric, add column updated_at timestamptz;
alter table estimate_households add column archived_at timestamptz, add column parcel_snapshot jsonb;
alter table property_evaluation_intakes add column archived_at timestamptz, add column parcel_snapshot jsonb,add column created_at timestamptz default now();
alter table household_estimate_versions add column payload jsonb,add column version int,add column created_at timestamptz default now();\`);
const prior = readFileSync('db/migrations/0025_lead_handoff_and_workflow_saves.sql','utf8');
await db.exec(prior.slice(prior.indexOf('create or replace function public.estimate_pipeline_value'),prior.indexOf('create or replace function public.assign_lead_workflow')));
await db.exec(readFileSync('db/migrations/0029_household_handoff_values.sql','utf8'));
await db.exec(readFileSync('db/migrations/0030_street_sales_assignment.sql','utf8'));
await db.exec(readFileSync('db/migrations/0030_street_sales_assignment.sql','utf8'));
const handoffId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', hId='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
await db.query(\`insert into leads(id,org_id,created_by,name,email,status,is_prelead,assigned_to,property_key,property_unit,source) values($1,$2,$3,'Street household','household@example.test','new',true,$4,'pilot-house','single','property-explorer')\`,[handoffId,org,admin,sales]);
await db.query(\`insert into estimate_households(id,org_id,parcel_key,unit_key,latest_version,parcel_snapshot) values($1,$2,'pilot-house','single',2,'{"properties":{"address":"10 Pilot Street","town":"Lowell","zip":"01852"}}')\`,[hId,org]);
const payload = {method:'automatic-heating-screen-v1',recommendedOptionId:'recommended',selectedOptionId:'selected', options:[{id:'recommended',installedCost:{typical:10000}},{id:'selected',installedCost:{typical:15500}}]};
await db.query(\`insert into household_estimate_versions(org_id,household_id,version,payload) values($1,$2,1,'{"results":{"installedPrice":9000}}'),($1,$2,2,$3)\`,[org,hId,JSON.stringify(payload)]);
assert.equal(Number((await db.query('select lead_saved_estimate_value($1,$2) value',[org,handoffId])).rows[0].value),15500);
assert.equal((await db.query('select lead_saved_estimate_value($1,$2) value',[other,handoffId])).rows[0].value,null);
const countBefore=Number((await db.query('select count(*) n from leads')).rows[0].n);
const stage={id:'assessment',name:'Assessment'};
const moved=(await db.query(\`select move_estimate_to_leads($1,'household',$2,$3,'general_rebates',$4,null,null,null,null,true,$5) result\`,[org,hId,admin,JSON.stringify(stage),sales])).rows[0].result;
assert.equal(moved.leadId,handoffId);
assert.equal(Number((await db.query('select count(*) n from leads')).rows[0].n),countBefore);
const converted=(await db.query('select * from leads where id=$1',[handoffId])).rows[0];
assert.equal(converted.is_prelead,false);assert.equal(converted.assigned_to,sales);assert.equal(Number(converted.estimated_value),15500);
assert.equal((await db.query('select evaluation_lead_id from estimate_households where id=$1',[hId])).rows[0].evaluation_lead_id,handoffId);
assert.equal(Number((await db.query('select count(*) n from household_estimate_versions where household_id=$1',[hId])).rows[0].n),2);
await db.query('update leads set estimated_value=20000 where id=$1',[handoffId]);
await db.query(\`select move_estimate_to_leads($1,'household',$2,$3,'turnkey',$4,null,null,null,null,true,$5)\`,[org,hId,admin,JSON.stringify(stage),other]);
assert.equal(Number((await db.query('select estimated_value from leads where id=$1',[handoffId])).rows[0].estimated_value),20000);
assert.equal((await db.query('select assigned_to from leads where id=$1',[handoffId])).rows[0].assigned_to,sales);
const backfillId='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const skippedId='ffffffff-ffff-4fff-8fff-ffffffffffff';
await db.query("insert into leads(id,org_id,created_by,name,email,status,is_prelead,source) values($1,$2,$3,'Existing Lead','existing@example.test','qualified',false,'manual'),($4,$2,null,'Unknown creator','unknown@example.test','qualified',false,'manual')",[backfillId,org,sales,skippedId]);
await db.exec(readFileSync('db/migrations/0038_backfill_unassigned_lead_creators.sql','utf8'));
assert.equal((await db.query('select assigned_to from leads where id=$1',[backfillId])).rows[0].assigned_to,sales);
assert.equal((await db.query('select assigned_to from leads where id=$1',[skippedId])).rows[0].assigned_to,null);
assert.equal((await db.query('select assigned_to from leads where id=$1',[handoffId])).rows[0].assigned_to,sales);
assert.equal((await db.query('select theme from organizations where id=$1',[org])).rows[0].theme.lead_workflows[handoffId].workflow_type,'general_rebates');
await db.query('update leads set estimated_value=null where id=$1',[handoffId]);
await db.exec(readFileSync('db/migrations/0029_household_handoff_values.sql','utf8'));
assert.equal(Number((await db.query('select estimated_value from leads where id=$1',[handoffId])).rows[0].estimated_value),15500);
const group=(owner,key)=>({owner,leadIds:[],properties:[{key,unit:'single',address:key,snapshot:{}}]});
await db.query('select crm_assign_sales_batch($1,$2,$3)',[org,admin,JSON.stringify([group(sales,'street-a'),group(other,'street-b')])]);
assert.equal((await db.query("select assigned_to from leads where property_key='street-a'")).rows[0].assigned_to,sales);
assert.equal((await db.query("select assigned_to from leads where property_key='street-b'")).rows[0].assigned_to,other);
await assert.rejects(db.query('select crm_assign_sales_batch($1,$2,$3)',[org,sales,JSON.stringify([group(sales,'forbidden')])]),/Administrator/);
await assert.rejects(db.query('select crm_assign_sales_batch($1,$2,$3)',[org,admin,JSON.stringify([group(sales,'rollback'),group(manager,'bad-owner')])]),/salesperson/);
assert.equal(Number((await db.query("select count(*) n from leads where property_key='rollback'")).rows[0].n),0);
const matches=(await db.query('select * from crm_sales_assignment_matches($1,$2)',[org,['pilot-house','street-a','street-b']])).rows;
assert.equal(matches.length,3);assert.equal(matches.find(x=>x.key==='pilot-house').is_prelead,false);
assert.equal((await db.query('select * from crm_sales_assignment_matches($1,$2)',[other,['pilot-house']])).rows.length,0);
await assert.rejects(asUser(sales,'select * from crm_sales_assignment_matches($1,$2)',[org,['street-a']]),/permission denied/);
await assert.rejects(asUser(sales,'select crm_assign_sales_batch($1,$2,$3)',[org,admin,JSON.stringify([group(sales,'forbidden')])]),/permission denied/);
await db.exec("reset role;select set_config('request.role','service_role',false)");
const streetA=(await db.query("select id,assigned_to from leads where property_key='street-a'")).rows[0];
const strict={owner:other,leadIds:[streetA.id],properties:[],preleadOnly:true,expectedOwners:{[streetA.id]:sales}};
await db.query('select crm_assign_sales_batch($1,$2,$3)',[org,admin,JSON.stringify([strict])]);
await assert.rejects(db.query('select crm_assign_sales_batch($1,$2,$3)',[org,admin,JSON.stringify([strict])]),/changed/);
await assert.rejects(db.query('select crm_assign_sales_batch($1,$2,$3)',[org,admin,JSON.stringify([{owner:other,leadIds:[handoffId],properties:[],preleadOnly:true,expectedOwners:{[handoffId]:sales}}])]),/changed/);
await assert.rejects(db.query('select crm_assign_sales_batch($1,$2,$3)',[org,admin,JSON.stringify([{...group(sales,'street-a'),preleadOnly:true,expectedOwners:{}}])]),/changed/);
assert.equal((await db.query('select assigned_to from leads where id=$1',[handoffId])).rows[0].assigned_to,sales);
await db.exec(readFileSync('db/migrations/0037_optional_lead_ownership.sql','utf8'));
const unassignedId='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const unassignedEstimate='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
await db.query(\`insert into leads(id,org_id,created_by,name,email,status,is_prelead,assigned_to,property_key,property_unit,source) values($1,$2,$3,'Optional owner','optional@example.test','new',true,$4,'optional-house','single','property-explorer')\`,[unassignedId,org,admin,sales]);
await db.query(\`insert into estimate_households(id,org_id,parcel_key,unit_key,latest_version,parcel_snapshot) values($1,$2,'optional-house','single',1,'{"properties":{"address":"11 Pilot Street","town":"Lowell"}}')\`,[unassignedEstimate,org]);
const unassigned=(await db.query(\`select move_estimate_to_leads($1,'household',$2,$3,'general_rebates',$4,null,null,null,null,true,null) result\`,[org,unassignedEstimate,admin,JSON.stringify(stage)])).rows[0].result;
assert.equal(unassigned.leadId,unassignedId);
assert.deepEqual((await db.query('select status,assigned_to from leads where id=$1',[unassignedId])).rows[0],{status:'qualified',assigned_to:null});
await db.exec(readFileSync('db/migrations/0039_require_active_lead_owner.sql','utf8'));
assert.equal((await db.query('select assigned_to from leads where id=$1',[skippedId])).rows[0].assigned_to,admin);
assert.equal((await db.query('select assigned_to from leads where id=$1',[unassignedId])).rows[0].assigned_to,admin);
assert.equal((await db.query('select assigned_to from leads where id=$1',[handoffId])).rows[0].assigned_to,sales);
await db.query('update leads set assigned_to=null where id=$1',[unassignedId]);
assert.notEqual((await db.query('select assigned_to from leads where id=$1',[unassignedId])).rows[0].assigned_to,admin);
const inbound=(await db.query("insert into leads(org_id,name,email,status,source) values($1,'Inbound','inbound@example.test','new','website') returning id,assigned_to,is_prelead",[org])).rows[0];
assert.equal(inbound.assigned_to,null);
assert.equal(inbound.is_prelead,true);
assert.equal((await db.query("select convert_prelead_workflow($1,$2,'general_rebates',$3,'qualified',$4,null) as moved",[org,inbound.id,JSON.stringify(stage),admin])).rows[0].moved,true);
assert.deepEqual((await db.query("select source,status,is_prelead,assigned_to from leads where id=$1",[inbound.id])).rows[0],
  {source:'website',status:'qualified',is_prelead:false,assigned_to:admin});
assert.equal((await db.query('select theme from organizations where id=$1',[org])).rows[0].theme.lead_workflows[inbound.id].installation_stage,'assessment');
const pipeline=(await db.query("insert into leads(org_id,name,email,status,source) values($1,'Pipeline','pipeline@example.test','qualified','api') returning assigned_to,is_prelead",[org])).rows[0];
assert.deepEqual(pipeline,{assigned_to:admin,is_prelead:false});
console.log('Household handoff SQL: estimate values, ownership, unassigned conversion, creator backfill, org isolation, and service-only access passed.');
`;
const path = resolve("tmp/integrated-household-handoff.mjs");
writeFileSync(
  path,
  base
    .replace("await db.close();", extra + "\nawait db.close();")
    .replaceAll(String.fromCharCode(92) + "`", "`"),
);
try {
  await import(pathToFileURL(path).href);
} finally {
  unlinkSync(path);
}
