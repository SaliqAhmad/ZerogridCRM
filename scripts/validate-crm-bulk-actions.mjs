import { readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
const base = readFileSync("scripts/validate-household-sales.mjs", "utf8").replace(
  "../tmp/household-sql-check/",
  "./household-sql-check/",
);
const extra = String.raw`
await db.exec("reset role;select set_config('request.role','service_role',false)");
await db.query("update organizations set status='active' where id=$1",[org]);
await db.exec(\`alter table estimate_households add column if not exists archived_at timestamptz;
alter table property_evaluation_intakes add column if not exists archived_at timestamptz;
create table organization_api_keys(id uuid primary key,org_id uuid,revoked_at timestamptz);
create table api_rate_limits(api_key_id uuid references organization_api_keys(id) on delete cascade);
create table audit_log(org_id uuid,actor_id uuid,action text,target_table text,target_id uuid,metadata jsonb);
create table profiles(id uuid primary key,full_name text,email text);
grant select on profiles to authenticated;
alter table household_estimate_versions add foreign key(household_id) references estimate_households(id) on delete cascade;\`);
await db.exec(readFileSync('db/migrations/0019_evaluation_delete.sql','utf8'));
await db.exec(readFileSync('db/migrations/0027_crm_bulk_actions.sql','utf8'));
await db.exec(readFileSync('db/migrations/0027_crm_bulk_actions.sql','utf8'));
const bulk=(action,items)=>db.query('select crm_bulk_action($1,$2,$3,$4)',[org,admin,action,JSON.stringify(items)]);
const row=(await db.query('select id,assigned_to from leads where id=$1',[id])).rows[0];
const target={kind:'lead',id,expected:null,owner:row.assigned_to};
await assert.rejects(bulk('archive',[target,{kind:'lead',id:'99999999-9999-4999-8999-999999999999',expected:null,owner:null}]));
assert.equal((await db.query('select deleted_at from leads where id=$1',[id])).rows[0].deleted_at,null);
assert.equal(Number((await db.query('select count(*) n from audit_log')).rows[0].n),0);
await bulk('archive',[target]);
const archived=(await db.query('select deleted_at from leads where id=$1',[id])).rows[0].deleted_at;
await bulk('restore',[{...target,expected:archived}]);
assert.equal((await db.query('select deleted_at from leads where id=$1',[id])).rows[0].deleted_at,null);
await assert.rejects(bulk('delete',[target]),/Unsupported action/);
const activeKey='88888888-8888-4888-8888-888888888888',revokedKey='99999999-9999-4999-8999-999999999999';
await db.query('insert into organization_api_keys values($1,$3,null),($2,$3,now())',[activeKey,revokedKey,org]);
await db.query('insert into api_rate_limits values($1)',[revokedKey]);
await assert.rejects(bulk('delete',[{kind:'key',id:activeKey,expected:null}]),/Archive or revoke/);
const h='66666666-6666-4666-8666-666666666666';
await db.query('insert into household_estimate_versions values($1,$2)',[org,h]);
await bulk('archive',[{kind:'household',id:h,expected:null}]);
const hstamp=(await db.query('select archived_at from estimate_households where id=$1',[h])).rows[0].archived_at;
await bulk('restore',[{kind:'household',id:h,expected:hstamp}]);
await bulk('archive',[{kind:'household',id:h,expected:null}]);
const latest=(await db.query('select archived_at from estimate_households where id=$1',[h])).rows[0].archived_at;
const revoked=(await db.query('select revoked_at from organization_api_keys where id=$1',[revokedKey])).rows[0].revoked_at;
await bulk('delete',[{kind:'household',id:h,expected:latest},{kind:'key',id:revokedKey,expected:revoked}]);
assert.equal((await db.query('select id from leads where id=$1',[id])).rows.length,1);
assert.equal((await db.query('select * from household_estimate_versions where household_id=$1',[h])).rows.length,0);
assert.equal((await db.query('select * from api_rate_limits')).rows.length,0);
assert.equal((await db.query('select * from organization_api_keys where id=$1',[activeKey])).rows.length,1);
await assert.rejects(asUser(other,'select crm_bulk_action($1,$2,$3,$4)',[org,other,'archive',JSON.stringify([target])]),/permission denied/);
await db.exec("reset role;select set_config('request.role','service_role',false)");
await db.query('insert into profiles values($1,$2,$3)',[other,'Sales person','sales@example.test']);
const page=(await asUser(admin,"select crm_sales_performance_page($1,1,1,'') result",[org])).rows[0].result;
assert.equal(page.rows.length,1);assert.ok(page.total>=2);
console.log('Migration 0027: rerun, all-or-nothing rollback, archive/restore, active-key protection, estimate/history deletion with linked Lead retained, rate-limit cleanup, caller restrictions and bounded performance passed.');
`;
const path = resolve("tmp/integrated-crm-bulk-fixture.mjs");
writeFileSync(
  path,
  base
    .replace("await db.close();", extra + String.fromCharCode(10) + "await db.close();")
    .replaceAll(String.fromCharCode(92) + "`", "`"),
);
try {
  await import(pathToFileURL(path).href);
} finally {
  unlinkSync(path);
}
