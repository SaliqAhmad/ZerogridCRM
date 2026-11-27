import { PGlite } from "./node_modules/@electric-sql/pglite/dist/index.js";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
const [org,actor,direct,legacy,prelead,bad]=Array.from({length:6},(_,i)=>"00000000-0000-0000-0000-00000000000"+(i+1));
await db.exec(`
create role anon; create role authenticated; create role service_role;
create table organizations(id uuid primary key,status text,theme jsonb);
create table organization_members(org_id uuid,user_id uuid,joined_at timestamptz);
create table leads(id uuid primary key,org_id uuid,created_by uuid,assigned_to uuid,name text,email text,phone text,address text,service_type text,status text,source text,estimated_value numeric,notes text,is_prelead boolean,deleted_at timestamptz);
create table lead_activities(org_id uuid,lead_id uuid,actor_id uuid,event_type text,description text,metadata jsonb);
insert into organizations values('${org}','active','{}');
insert into organization_members values('${org}','${actor}',now());
insert into leads(id,org_id,status,source,is_prelead,name,assigned_to) values
  ('${legacy}','${org}','new','manual',false,'Keep name','${actor}'),
  ('${prelead}','${org}','new','manual',true,'Pre-lead','${actor}');
`);
const old=readFileSync("db/migrations/0025_lead_handoff_and_workflow_saves.sql","utf8");
await db.exec(old.slice(old.indexOf("create or replace function public.assign_lead_workflow("),old.indexOf("create or replace function public.move_estimate_to_leads(")));
await db.exec(readFileSync("db/migrations/0035_qualified_direct_leads.sql","utf8"));
const st={id:"assessment",name:"Assessment"};
const contact={name:"Owner",email:"test@example.invalid",address:"10 Example St",estimated_value:8300,status:"won"};
const create=(id,type)=>db.query("select create_qualified_workspace_lead($1,$2,$3,$2,$4,$5,$6)",[org,actor,id,contact,type,st]);
const repair=(id)=>db.query("select qualify_legacy_direct_lead($1,$2,$3,'turnkey',$4)",[org,id,actor,st]);
await create(direct,"general_rebates");
await assert.rejects(create(bad,"custom_missing"));
await repair(legacy);
await assert.rejects(repair(prelead));
await assert.rejects(repair(legacy));
const result=await db.query("select id,status,name,assigned_to from leads order by id");
assert.deepEqual(result.rows.map(r=>r.status),["qualified","qualified","new"]);
assert.equal(result.rows[1].name,"Keep name");
assert.equal(result.rows[1].assigned_to,actor);
const state=(await db.query("select theme from organizations")).rows[0].theme.lead_workflows;
assert.equal(state[direct].workflow_type,"general_rebates");
assert.equal(state[legacy].workflow_type,"turnkey");
assert.equal(Object.keys(state).length,2);
await db.exec("set role authenticated");
await assert.rejects(create(bad,"turnkey"));
await assert.rejects(repair(legacy));
console.log("Direct Lead SQL passed creation, rollback, legacy repair, and authenticated RPC denial");
const legacyRows=[
 ["maria nunez","maria123@yahoo.com","570 canton st stoughton ma 02072"],
 ["Test Ramon","test@gmail.com","47 CIDALIA DRIVE LOWELL MA"],
 ["New Lead","newlead@gmail.com","47 cidalia"]
];
const ids=legacyRows.map((_,i)=>"10000000-0000-0000-0000-00000000000"+(i+1));
await db.exec("reset role");
for (const [i,row] of legacyRows.entries()) {
 await db.query("insert into leads(id,org_id,status,source,is_prelead,name,email,address,assigned_to) values($1,$2,'new','manual',false,$3,$4,$5,$6)",[ids[i],org,...row,actor]);
}
await db.query("insert into leads(id,org_id,status,source,is_prelead,name,email,address) values($1,$2,'new','manual',true,$3,$4,$5)",[bad,org,...legacyRows[0]]);
const correction=readFileSync("db/migrations/0036_correct_legacy_direct_leads.sql","utf8");
await db.exec(correction);
await db.exec(correction);
const repaired=(await db.query("select status,assigned_to from leads where id = any($1::uuid[])",[ids])).rows;
assert.equal(repaired.length,3);
assert(repaired.every(row=>row.status==="qualified" && row.assigned_to===actor));
assert.equal((await db.query("select status from leads where id=$1",[bad])).rows[0].status,"new");
assert.equal((await db.query("select count(*)::int as n from lead_activities where metadata->>'correction'='0036'")).rows[0].n,3);
await repair(ids[0]);
assert.equal((await db.query("select theme from organizations")).rows[0].theme.lead_workflows[ids[0]].workflow_type,"turnkey");
console.log("Three-record correction passed matching, scope, repeat application, and subsequent workflow assignment");
await db.close();

