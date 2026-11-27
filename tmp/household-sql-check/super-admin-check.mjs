import {PGlite} from "./node_modules/@electric-sql/pglite/dist/index.js";
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
const db=new PGlite();
await db.exec(`
create role anon; create role authenticated; create role service_role;
create table organizations(id uuid primary key);
create table organization_members(org_id uuid references organizations(id) on delete cascade,user_id uuid);
create table workspace_super_admins(org_id uuid,user_id uuid);
grant select,delete on organization_members to service_role;
insert into organizations values('00000000-0000-0000-0000-000000000001');
insert into organization_members values
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002'),
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003');
insert into workspace_super_admins select * from organization_members where user_id::text like '%2';
`);
await db.exec(readFileSync("db/migrations/0040_protect_super_admin_membership.sql","utf8"));
await db.exec("set role service_role");
await assert.rejects(db.exec("delete from organization_members where user_id::text like '%2'"),/Demote this Super Admin/);
await db.exec("delete from organization_members where user_id::text like '%3'");
assert.equal((await db.query("select user_id from organization_members")).rows.length,1);
await db.exec("reset role; delete from organizations");
assert.equal((await db.query("select user_id from organization_members")).rows.length,0);
console.log("Super Admin deletion protection and legitimate removals passed");
await db.close();
