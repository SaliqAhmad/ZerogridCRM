import { PGlite } from "./node_modules/@electric-sql/pglite/dist/index.js";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
const org = "33fd5846-363f-4c53-8eb5-dd492c732aaf";
const hanan = "ae9f1ffe-19bf-447d-a0a9-e8e98adb279e";
const saliq = "c248dde8-24f6-4860-9428-23905aa49cd7";
const owner = "10000000-0000-4000-8000-000000000001";
const regular = "10000000-0000-4000-8000-000000000002";
const otherOrg = "10000000-0000-4000-8000-000000000003";
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth;
create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.uid',true),'')::uuid$$;
create type public.org_role as enum ('admin','sales');
create table organizations(id uuid primary key,owner_id uuid,theme jsonb,status text default 'active');
create table organization_members(org_id uuid,user_id uuid,role org_role,joined_at timestamptz default now(),primary key(org_id,user_id));
create table workspace_super_admins(org_id uuid,user_id uuid,primary key(org_id,user_id));
create table audit_log(org_id uuid,actor_id uuid,action text,target_table text,target_id uuid,metadata jsonb);
insert into organizations(id,owner_id,theme) values ('${org}','${owner}','{}'),('${otherOrg}','${owner}','{}');
insert into auth.users values ('${hanan}','Hanan@evecture.com',now()),('${saliq}','saliq@evecture.com',now());
insert into organization_members(org_id,user_id,role) values ('${org}','${owner}','admin'),('${org}','${hanan}','admin'),('${org}','${saliq}','admin'),('${org}','${regular}','sales'),('${otherOrg}','${hanan}','admin');
insert into workspace_super_admins values ('${org}','${owner}');
`);
for (const path of ["0040_protect_super_admin_membership.sql","0041_team_admin_boundaries.sql","0047_protected_workspace_devs.sql","0047_protected_workspace_devs.sql"]) {
  await db.exec(readFileSync("db/migrations/"+path,"utf8"));
}
const authority = (await db.query("select org_id,user_id from workspace_super_admins order by user_id")).rows;
assert.deepEqual(authority,[owner,hanan,saliq].map(user_id=>({org_id:org,user_id})));
for(const userId of [hanan,saliq]){
  await db.query("select set_config('request.uid',$1,false)",[userId]);
  assert.equal((await db.query("select workspace_has_permission($1,'finances.view') as allowed",[org])).rows[0].allowed,true);
  assert.equal((await db.query("select workspace_has_permission($1,'finances.view') as allowed",[otherOrg])).rows[0].allowed,false);
  await assert.rejects(db.query("select set_workspace_member_role($1,$2,$3,$4)",[org,owner,userId,"sales"]),/Dev membership is protected/);
  await assert.rejects(db.query("delete from workspace_super_admins where org_id=$1 and user_id=$2",[org,userId]),/Dev grant is protected/);
  await assert.rejects(db.query("delete from organization_members where org_id=$1 and user_id=$2",[org,userId]),/Super Admin before removing/);
}
await assert.rejects(db.query("select set_workspace_member_role($1,$2,$3,$4)",[org,owner,regular,"dev"]),/role/i);
await db.close();
console.log("PASS SQL verified two fixed Dev grants, workspace-only finance access, protected demotion/removal, and a rerunnable migration.");
