import { PGlite } from "../tmp/household-sql-check/node_modules/@electric-sql/pglite/dist/index.js";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
await db.exec(`
create role anon; create role authenticated; create role service_role bypassrls;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.uid',true),'')::uuid$$;
create function auth.role() returns text language sql stable as $$select current_setting('request.role',true)$$;
create table organizations(id uuid primary key,status text default 'active',theme jsonb default '{}');
create table organization_members(org_id uuid,user_id uuid,role text,joined_at timestamptz default now());
create table leads(id uuid primary key default gen_random_uuid(),org_id uuid,created_by uuid,name text,email text,phone text,address text,service_type text,status text,source text,is_prelead boolean default true,assigned_to uuid,deleted_at timestamptz,created_at timestamptz default now(),constraint leads_check check(email is not null or phone is not null));
create table lead_notes(org_id uuid,lead_id uuid);
create table lead_activities(org_id uuid,lead_id uuid,actor_id uuid,event_type text,description text,metadata jsonb,created_at timestamptz default now());
create table lead_tasks(id uuid default gen_random_uuid(),org_id uuid,lead_id uuid,title text,due_date date,assigned_to uuid,assignee_ids uuid[],created_by uuid,status text);
create table estimate_households(id uuid primary key,org_id uuid,parcel_key text,unit_key text,evaluation_lead_id uuid,footprint text,latest_version int default 1);
create table household_estimate_versions(org_id uuid,household_id uuid);
create table property_evaluation_intakes(id uuid,org_id uuid,lead_id uuid,household_id uuid,evaluation_lead_id uuid);
create table property_prospects(id uuid default gen_random_uuid(),org_id uuid,parcel_key text,snapshot jsonb,retrieved_at timestamptz,created_by uuid,lead_id uuid,unique(org_id,parcel_key));
create view property_evaluation_queue with(security_invoker=true) as select id,org_id from estimate_households;
create table workspace_notifications(org_id uuid,user_id uuid,kind text,target_id text,occurred_at timestamptz default now(),read_at timestamptz,primary key(org_id,user_id,kind,target_id));
create table task_assignment_notifications(org_id uuid,user_id uuid,task_id uuid,assigned_at timestamptz,read_at timestamptz);
create table chat_messages(id uuid,org_id uuid,room_id uuid,deleted_at timestamptz);
create table chat_rooms(id uuid,org_id uuid,name text);
create function public.workspace_has_permission(uuid,text) returns boolean language sql stable as $$select exists(select 1 from public.organization_members where org_id=$1 and user_id=auth.uid() and joined_at is not null)$$;
create function public.has_org_role(uuid,uuid,text) returns boolean language sql stable as $$select exists(select 1 from public.organization_members where user_id=$1 and org_id=$2 and role=$3)$$;
create function public.can_use_workspace_chat(uuid) returns boolean language sql stable as $$select true$$;
grant usage on schema auth,public to authenticated;
grant execute on all functions in schema auth to authenticated;
grant select,insert,update,delete on all tables in schema public to authenticated;
`);
for (const table of [
  "leads",
  "lead_notes",
  "lead_activities",
  "lead_tasks",
  "estimate_households",
  "household_estimate_versions",
  "property_evaluation_intakes",
  "property_prospects",
  "workspace_notifications",
  "task_assignment_notifications",
]) {
  await db.exec(`alter table ${table} enable row level security;`);
  if (
    ![
      "estimate_households",
      "household_estimate_versions",
      "property_evaluation_intakes",
      "property_prospects",
    ].includes(table)
  )
    await db.exec(
      `create policy base_access on ${table} for all to authenticated using(true) with check(true)`,
    );
}
await db.exec(readFileSync("db/migrations/0026_household_sales_access.sql", "utf8"));
await db.exec(readFileSync("db/migrations/0026_household_sales_access.sql", "utf8"));
const org = "11111111-1111-4111-8111-111111111111",
  admin = "22222222-2222-4222-8222-222222222222",
  sales = "33333333-3333-4333-8333-333333333333",
  other = "44444444-4444-4444-8444-444444444444",
  manager = "55555555-5555-4555-8555-555555555555";
await db.query(`insert into organizations values($1,'active',$2)`, [
  org,
  JSON.stringify({ member_roles: { [manager]: "manager" } }),
]);
for (const [id, role] of [
  [admin, "admin"],
  [sales, "sales"],
  [other, "sales"],
  [manager, "sales"],
])
  await db.query("insert into organization_members values($1,$2,$3,now())", [org, id, role]);
await db.exec(`select set_config('request.role','service_role',false)`);
const property = {
  key: "parcel",
  unit: "single",
  address: "1 TEST ST",
  snapshot: { properties: { key: "parcel" } },
};
// Include the deployed 0016 placement trigger, which the original fixture omitted.
const placement = readFileSync("db/migrations/0016_prelead_placement.sql", "utf8");
await db.exec(
  placement.slice(
    placement.indexOf("create or replace function public.guard_prelead_placement()"),
    placement.indexOf("create or replace function public.convert_prelead_workflow("),
  ),
);
await assert.rejects(
  db.query(`select crm_assign_households($1,$2,$3,'{}',$4)`, [
    org,
    admin,
    sales,
    JSON.stringify([property]),
  ]),
  (error) => error.code === "23514" && error.message.includes("leads_contact_or_property"),
);
assert.equal((await db.query("select count(*)::int n from leads")).rows[0].n, 0);
await db.exec(readFileSync("db/migrations/0028_property_explorer_assignment.sql", "utf8"));
await db.exec(readFileSync("db/migrations/0028_property_explorer_assignment.sql", "utf8"));
await db.query(`select crm_assign_households($1,$2,$3,'{}',$4)`, [
  org,
  admin,
  sales,
  JSON.stringify([property]),
]);
await db.query(`select crm_assign_households($1,$2,$3,'{}',$4)`, [
  org,
  admin,
  sales,
  JSON.stringify([property]),
]);
assert.equal((await db.query("select count(*)::int n from leads")).rows[0].n, 1);
const id = (await db.query("select id from leads")).rows[0].id;
assert.equal(
  (await db.query("select is_prelead from leads where id=$1", [id])).rows[0].is_prelead,
  true,
);
assert.equal(
  (
    await db.query(
      "select count(*)::int n from lead_activities where event_type='household_assigned'",
    )
  ).rows[0].n,
  1,
);
await db.query(`select crm_assign_households($1,$2,$3,'{}',$4)`, [
  org,
  admin,
  other,
  JSON.stringify([{ ...property, key: "parcel2" }]),
]);
const oid = (await db.query("select id from leads where property_key='parcel2'")).rows[0].id;
await db.query(
  `insert into estimate_households(id,org_id,parcel_key,unit_key,evaluation_lead_id) values('66666666-6666-4666-8666-666666666666',$1,'parcel','single',null),('77777777-7777-4777-8777-777777777777',$1,'parcel2','single',null)`,
  [org],
);
await db.query(
  `select crm_update_outreach($1,$2,$3,'follow_up','Call tomorrow','2026-11-15T12:00:00Z')`,
  [org, id, sales],
);
await db.query(
  `insert into lead_activities(org_id,lead_id,actor_id,event_type,metadata) values($1,$2,$3,'call_logged','{"outcome":"Answered"}'),($1,$2,$3,'call_logged','{"outcome":"No answer"}'),($1,$2,$3,'visit_logged','{"outcome":"Completed"}')`,
  [org, id, sales],
);
const asUser = async (user, sql, params = []) => {
  await db.exec(
    `reset role; select set_config('request.uid','${user}',false);select set_config('request.role','authenticated',false);set role authenticated;`,
  );
  return db.query(sql, params);
};
assert.equal((await asUser(sales, "select count(*)::int n from leads")).rows[0].n, 1);
assert.equal((await asUser(sales, "select count(*)::int n from estimate_households")).rows[0].n, 1);
assert.equal((await asUser(other, "select count(*)::int n from estimate_households")).rows[0].n, 1);
assert.equal((await asUser(manager, "select count(*)::int n from leads")).rows[0].n, 2);
assert.equal((await asUser(admin, "select count(*)::int n from leads")).rows[0].n, 2);
await assert.rejects(
  asUser(sales, "update leads set assigned_to=$1 where id=$2", [other, id]),
  /Only Admins/,
);
assert.equal(
  (await asUser(sales, "update leads set name=$1 where id=$2 returning id", ["Hacked", oid])).rows
    .length,
  0,
);
const metrics = (await asUser(admin, "select * from crm_sales_performance($1)", [org])).rows;
const metric = metrics.find((r) => r.user_id === sales);
assert.equal(Number(metric.hits), 1);
assert.equal(Number(metric.followups), 1);
assert.equal(
  (await asUser(sales, "select * from crm_sales_performance($1)", [org])).rows.length,
  1,
);
await db.exec(`reset role;select set_config('request.role','service_role',false)`);
await db.query("select crm_assign_households($1,$2,$3,$4,'[]')", [org, admin, other, [id]]);
assert.equal((await asUser(sales, "select count(*)::int n from estimate_households")).rows[0].n, 0);
assert.equal(
  (await asUser(other, "select assigned_to from lead_tasks where lead_id=$1", [id])).rows[0]
    .assigned_to,
  other,
);
assert.equal((await asUser(other, "select count(*)::int n from estimate_households")).rows[0].n, 2);
await db.exec(`reset role;select set_config('request.role','service_role',false)`);
await assert.rejects(
  db.query(`select crm_assign_households($1,$2,$3,$4,'[]')`, [org, sales, other, [id]]),
  /Administrator/,
);
await assert.rejects(
  db.query(`update leads set is_prelead=false where id=$1`, [id]),
  /leads_contact_or_property/,
);
await db.query(`update leads set email='test@example.test',is_prelead=false where id=$1`, [id]);
assert.equal(
  Number(
    (await asUser(admin, "select * from crm_sales_performance($1)", [org])).rows.find(
      (r) => r.user_id === other,
    ).converted,
  ),
  1,
);
await assert.rejects(
  asUser(
    other,
    `insert into lead_activities(org_id,lead_id,actor_id,event_type,metadata) values($1,$2,$3,'household_converted','{}')`,
    [org, id, other],
  ),
  /recorded by the CRM/,
);
await db.exec(`reset role;select set_config('request.role','service_role',false)`);
await asUser(
  other,
  `insert into lead_activities(org_id,lead_id,actor_id,event_type,metadata) values($1,$2,$3,'call_logged','{"outcome":"Answered"}')`,
  [org, oid, other],
);
assert.equal(
  (await asUser(other, "select outreach_status from leads where id=$1", [oid])).rows[0]
    .outreach_status,
  "contacted",
);
await db.exec(`reset role;select set_config('request.role','service_role',false)`);
// Sales can insert a self-owned lead, but the read policy cannot find it during RETURNING.
const manualLeadId = "66666666-6666-4666-8666-666666666666";
const manualLeadSql = `insert into leads(id,org_id,created_by,assigned_to,name,email,service_type,status,source)
  values($1,$2,$3,$4,'Manual Sales Lead','manual-lead@example.test','hvac','new','manual')`;
await assert.rejects(
  asUser(sales, `${manualLeadSql} returning id`, [manualLeadId, org, sales, sales]),
  (error) => error.code === "42501",
);
await assert.rejects(
  asUser(sales, manualLeadSql, [manualLeadId, org, sales, other]),
  /New records must be assigned to yourself/,
);
await asUser(sales, manualLeadSql, [manualLeadId, org, sales, sales]);
assert.deepEqual(
  (
    await asUser(sales, "select id, service_type, assigned_to, is_prelead from leads where id=$1", [
      manualLeadId,
    ])
  ).rows,
  [{ id: manualLeadId, service_type: "hvac", assigned_to: sales, is_prelead: false }],
);
assert.equal(
  (await asUser(other, "select id from leads where id=$1", [manualLeadId])).rows.length,
  0,
);
const importSql = `insert into leads(id,org_id,created_by,assigned_to,name,email,service_type,status,source)
  values($1,$2,$3,$4,'CSV Pre-Lead',$5,'hvac','new','pre-lead')`;
for (const [actor, owner] of [
  [admin, null],
  [sales, sales],
]) {
  const importId = crypto.randomUUID();
  const row = [importId, org, actor, owner, `${actor}@import.example.test`];
  await assert.rejects(asUser(actor, `${importSql} returning id`, row), { code: "42501" });
  await asUser(actor, importSql, row);
  const saved = await asUser(
    actor,
    "select is_prelead, status, assigned_to from leads where id=$1",
    [importId],
  );
  assert.deepEqual(saved.rows, [{ is_prelead: true, status: "new", assigned_to: owner }]);
}
const directImportId = crypto.randomUUID();
await asUser(admin, importSql.replace("'pre-lead'", "'crm-import'"), [
  directImportId,
  org,
  admin,
  null,
  "pipeline-import@example.test",
]);
assert.deepEqual(
  (await asUser(admin, "select is_prelead from leads where id=$1", [directImportId])).rows,
  [{ is_prelead: false }],
);
await db.exec(`reset role;select set_config('request.role','service_role',false)`);
await db.query(`update organizations set status='suspended' where id=$1`, [org]);
assert.equal((await asUser(other, "select count(*)::int n from leads")).rows[0].n, 0);
console.log(
  "Migration 0026: compiled; Sales lead creation, property dedupe, assignment/reassignment, own-record RLS, Manager/Admin scope, estimate scoping, outreach/tasks, performance, conversion credit and contact protection passed.",
);
await db.close();
