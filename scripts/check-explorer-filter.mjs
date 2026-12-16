// Uses the same local PGlite install as validate-household-sales.mjs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "../tmp/household-sql-check/node_modules/@electric-sql/pglite/dist/index.js";
const db = new PGlite();
const org = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
try {
  await db.exec(`
create role anon;
create role authenticated;
create schema auth;
grant usage on schema auth to authenticated;
create function auth.uid() returns uuid language sql as $$select '${org}'::uuid$$;
create table leads(id int,org_id uuid,property_key text,assigned_to uuid,is_prelead boolean,deleted_at timestamp);
create table estimate_households(org_id uuid,parcel_key text,evaluation_lead_id int);
create table property_prospects(org_id uuid,parcel_key text,lead_id int);
insert into leads values
(1,'${org}','direct','${org}',true,null),
(2,'${org}','other','${other}',false,null),
(3,'${org}','deleted','${org}',true,now()),
(4,'${other}','foreign','${org}',true,null),
(5,'${org}','hidden','${org}',true,null);
insert into estimate_households values ('${org}','estimate',1),('${org}','hidden-link',5);
insert into property_prospects values ('${org}','saved',2),('${org}','direct',1);
alter table leads enable row level security;
create policy visible on leads for select using(id<>5);
grant select on leads,estimate_households,property_prospects to authenticated;
`);
  await db.exec(readFileSync("db/migrations/0066_explorer_assignment_filter.sql", "utf8"));
  await db.exec("set role authenticated");
  for (const mine of [true, false]) {
    const result = await db.query("select explorer_assignment_filter($1,$2,$3) as matches", [
      org,
      ["direct", "estimate", "saved", "other", "deleted", "foreign", "hidden", "hidden-link"],
      mine,
    ]);
    assert.deepEqual(
      result.rows[0].matches.map((r) => r[0]).sort(),
      mine ? ["direct", "estimate"] : ["direct", "estimate", "other", "saved"],
    );
  }
  console.log("Explorer filter ownership, links, RLS and workspace checks passed.");
} finally {
  await db.close();
}
