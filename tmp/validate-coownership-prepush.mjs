// npm install --prefix tmp/intake-pg-runtime --no-save embedded-postgres@18.6.0-beta.19
import EmbeddedPostgres from "./intake-pg-runtime/node_modules/embedded-postgres/dist/index.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const databaseDir = await mkdtemp(join(process.cwd(), "tmp", "zerogrid-coowners-"));
const postgres = new EmbeddedPostgres({
  databaseDir,
  port: 55445,
  password: randomUUID(),
  postgresFlags: ["-h", "127.0.0.1"],
  persistent: false,
  onLog: (message) => console.log(message.trim()),
});
const clients = [];
let started = false;
const org = "33fd5846-363f-4c53-8eb5-dd492c732aaf";
const mohsin = randomUUID(),
  patrick = randomUUID(),
  hanan = randomUUID(),
  otherOrg = randomUUID();
let db;
async function respond(actor, request, decision = "approve", client = db) {
  return client.query("select public.respond_coowner_stepdown($1,$2,$3,$4)", [
    org,
    actor,
    request,
    decision,
  ]);
}
async function request(actor, target) {
  return (
    await db.query("select public.request_coowner_stepdown($1,$2,$3) as id", [org, actor, target])
  ).rows[0].id;
}
try {
  await postgres.initialise();
  await postgres.start();
  started = true;
  for (let i = 0; i < 3; i++) {
    const client = postgres.getPgClient("postgres", "127.0.0.1");
    await client.connect();
    clients.push(client);
  }
  db = clients[0];
  await db.query(`
   create role anon;create role authenticated;create role service_role bypassrls;
   create schema auth;create table auth.users(id uuid primary key,raw_user_meta_data jsonb,email text);
   create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;
   create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
   create table storage.objects(bucket_id text,name text);
 `);
  for (const name of [
    "0001_servn_init",
    "0003_leads_owner_qualified",
    "0004_lead_tasks",
    "0006_org_theme",
    "0008_manual_team_invitations",
    "0015_task_assignees",
    "0016_prelead_placement",
    "0028_property_explorer_assignment",
    "0039_require_active_lead_owner",
  ]) {
    await db.query(await readFile(`db/migrations/${name}.sql`, "utf8"));
  }
  await db.query(
    (await readFile("db/migrations/0024_super_admin_financial_access.sql", "utf8")).split(
      "-- Bootstrap",
    )[0] + "commit;",
  );
  await db.query(
    "create table public.workspace_notifications(org_id uuid,user_id uuid,kind text,target_id text)",
  );
  for (const name of [
    "0040_protect_super_admin_membership",
    "0041_team_admin_boundaries",
    "0043_atomic_member_removal",
    "0044_sales_team_visibility",
  ]) {
    await db.query(await readFile(`db/migrations/${name}.sql`, "utf8"));
  }
  await db.query(
    "insert into auth.users(id,email)values($1,'mohsin@zerogridhomes.com'),($2,'patrick@zerogridhomes.com'),($3,'hanan@evecture.com')",
    [mohsin, patrick, hanan],
  );
  await db.query(
    "insert into public.organizations(id,name,slug,owner_id)values($1,'ZeroGrid','zerogrid',$3),($2,'Other','other',$3)",
    [org, otherOrg, hanan],
  );
  for (const workspace of [org, otherOrg]) {
    for (const user of [mohsin, patrick, hanan]) {
      await db.query(
        "insert into public.organization_members(org_id,user_id,role,joined_at)values($1,$2,'admin',now())",
        [workspace, user],
      );
    }
  }
  await db.query("insert into public.workspace_super_admins values($1,$2,now()),($1,$3,now())", [
    org,
    mohsin,
    patrick,
  ]);
  await db.query(await readFile("db/migrations/0045_coowner_approval.sql", "utf8"));
  const owners = await db.query("select user_id from public.workspace_owners where org_id=$1", [
    org,
  ]);
  assert.deepEqual(new Set(owners.rows.map((row) => row.user_id)), new Set([mohsin, patrick]));
  assert.equal(
    (await db.query("select owner_id from public.organizations where id=$1", [org])).rows[0]
      .owner_id,
    mohsin,
  );
  assert.equal(
    (
      await db.query("select count(*)::int as n from public.workspace_owners where org_id=$1", [
        otherOrg,
      ])
    ).rows[0].n,
    0,
  );
  assert.equal(
    (await db.query("select owner_id from public.organizations where id=$1", [otherOrg])).rows[0]
      .owner_id,
    hanan,
  );
  assert.equal(
    (
      await db.query(
        "select count(*)::int as n from public.workspace_super_admins where org_id=$1",
        [otherOrg],
      )
    ).rows[0].n,
    0,
  );
  assert.equal(
    (
      await db.query(
        "select count(*)::int as n from public.workspace_super_admins where org_id=$1 and user_id=$2",
        [org, hanan],
      )
    ).rows[0].n,
    0,
  );
  assert.equal(
    (
      await db.query(
        "select theme->'member_roles'->>$2 as role from public.organizations where id=$1",
        [org, hanan],
      )
    ).rows[0].role,
    "admin",
  );
  await assert.rejects(
    db.query("select public.set_workspace_member_role($1,$2,$3,'admin')", [org, mohsin, patrick]),
    /approval/,
  );
  await assert.rejects(
    db.query("delete from public.organization_members where org_id=$1 and user_id=$2", [
      org,
      patrick,
    ]),
    /co-owner|Super Admin/,
  );
  await assert.rejects(
    db.query("delete from public.workspace_super_admins where org_id=$1 and user_id=$2", [
      org,
      patrick,
    ]),
    /approval/,
  );
  await assert.rejects(request(hanan, patrick), /active co-owners/);
  await assert.rejects(request(mohsin, mohsin), /Another co-owner/);
  await assert.rejects(
    db.query("select public.set_workspace_member_proposal_access($1,$2,$3,false)", [
      org,
      mohsin,
      patrick,
    ]),
    /protected/,
  );
  const pending = await request(mohsin, patrick);
  await assert.rejects(respond(mohsin, pending), /affected co-owner/);
  await assert.rejects(respond(hanan, pending), /co-owner access/);
  await assert.rejects(request(mohsin, patrick), /already pending/);
  await respond(patrick, pending, "decline");
  await assert.rejects(respond(patrick, pending), /already been handled/);
  const cancelled = await request(mohsin, patrick);
  await respond(mohsin, cancelled, "cancel");
  const expired = await request(mohsin, patrick);
  await db.query(
    "update public.ownership_change_requests set expires_at=now()-interval '1 second' where id=$1",
    [expired],
  );
  await assert.rejects(respond(patrick, expired), /expired/);
  const fresh = await request(mohsin, patrick);
  assert.notEqual(fresh, expired);
  const reverse = await request(patrick, mohsin);

  // Two simultaneous consent responses serialize through the organization lock.
  const [first, second] = clients.slice(1);
  const results = await Promise.allSettled([
    respond(patrick, fresh, "approve", first),
    respond(mohsin, reverse, "approve", second),
  ]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(
    (
      await db.query("select count(*)::int as n from public.workspace_owners where org_id=$1", [
        org,
      ])
    ).rows[0].n,
    1,
  );
  const remaining = (
    await db.query("select user_id from public.workspace_owners where org_id=$1", [org])
  ).rows[0].user_id;
  const steppedDown = remaining === mohsin ? patrick : mohsin;
  assert.equal(
    (
      await db.query(
        "select count(*)::int as n from public.organization_members where org_id=$1 and user_id=$2",
        [org, steppedDown],
      )
    ).rows[0].n,
    1,
  );
  assert.equal(
    (
      await db.query(
        "select count(*)::int as n from public.workspace_super_admins where org_id=$1 and user_id=$2",
        [org, steppedDown],
      )
    ).rows[0].n,
    0,
  );
  assert.equal(
    (await db.query("select owner_id from public.organizations where id=$1", [org])).rows[0]
      .owner_id,
    remaining,
  );
  await assert.rejects(
    db.query("delete from public.workspace_owners where org_id=$1", [org]),
    /at least one/,
  );
  await assert.rejects(
    db.query(
      "update public.organization_members set joined_at=null where org_id=$1 and user_id=$2",
      [org, remaining],
    ),
    /protected/,
  );
  await db.query("set role authenticated");
  await assert.rejects(request(remaining, steppedDown), { code: "42501" });
  await db.query("reset role");
  assert.equal(
    (
      await db.query(
        "select count(*)::int as n from public.audit_log where org_id=$1 and action='ownership.stepdown_approve'",
        [org],
      )
    ).rows[0].n,
    1,
  );
  assert.equal((await db.query("select count(*)::int as n from auth.users")).rows[0].n, 3);
  await assert.rejects(
    db.query("delete from auth.users where id=$1", [remaining]),
    /co-owner|Super Admin/,
  );
  const work = randomUUID(),
    task = randomUUID();
  await db.query(
    "insert into public.leads(id,org_id,name,email,source,service_type,status,assigned_to)values($1,$2,'Transferred household','household@example.test','manual','hvac','qualified',$3)",
    [work, org, steppedDown],
  );
  await db.query(
    "insert into public.lead_tasks(id,org_id,lead_id,title,due_date,assignee_ids)values($1,$2,$3,'Call household',current_date,$4)",
    [task, org, work, [steppedDown]],
  );
  const impact = (
    await db.query("select public.member_removal_impact($1,$2,$3) as result", [
      org,
      remaining,
      steppedDown,
    ])
  ).rows[0].result;
  await db.query("select public.remove_workspace_member($1,$2,$3,$4,$5)", [
    org,
    remaining,
    steppedDown,
    remaining,
    impact.revision,
  ]);
  assert.equal(
    (await db.query("select assigned_to from public.leads where id=$1", [work])).rows[0]
      .assigned_to,
    remaining,
  );
  assert.deepEqual(
    (await db.query("select assignee_ids from public.lead_tasks where id=$1", [task])).rows[0]
      .assignee_ids,
    [remaining],
  );
  assert.equal(
    (await db.query("select count(*)::int as n from auth.users where id=$1", [steppedDown])).rows[0]
      .n,
    1,
  );
  console.log(
    "PASS exact co-owner bootstrap, Hanan Admin, other-workspace isolation, protected roles/memberships, consent, decline/cancel/expiry, replay rejection, concurrent approvals, last-owner protection, audit history and work transfer after approved step-down.",
  );
} finally {
  for (const client of clients) {
    await client.query("rollback").catch(() => {});
    await client.end();
  }
  if (started) await postgres.stop();
}
