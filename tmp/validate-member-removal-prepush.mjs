// Optional runtime: npm install --prefix tmp/intake-pg-runtime --no-save embedded-postgres@18.6.0-beta.19
import EmbeddedPostgres from "./intake-pg-runtime/node_modules/embedded-postgres/dist/index.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const databaseDir = await mkdtemp(join(process.cwd(), "tmp", "zerogrid-removal-"));
const postgres = new EmbeddedPostgres({
  databaseDir,
  port: 55443,
  password: randomUUID(),
  postgresFlags: ["-h", "127.0.0.1"],
  persistent: false,
  onLog: (message) => console.log(message.trim()),
});
const clients = [];
let started = false;
const org = randomUUID(),
  otherOrg = randomUUID(),
  actor = randomUUID(),
  target = randomUUID(),
  replacement = randomUUID(),
  collaborator = randomUUID();
let db;
const preview = async (user = actor, removed = target) =>
  (await db.query("select public.member_removal_impact($1,$2,$3) as result", [org, user, removed]))
    .rows[0].result;
const remove = async (revision, next = replacement, user = actor, removed = target) =>
  db.query("select public.remove_workspace_member($1,$2,$3,$4,$5) as result", [
    org,
    user,
    removed,
    next,
    revision,
  ]);
try {
  await postgres.initialise();
  await postgres.start();
  started = true;
  for (let i = 0; i < 3; i++) {
    const c = postgres.getPgClient("postgres", "127.0.0.1");
    await c.connect();
    clients.push(c);
  }
  db = clients[0];
  await db.query(`
    create role anon;create role authenticated;create role service_role bypassrls;
    create schema auth;create table auth.users(id uuid primary key,raw_user_meta_data jsonb,email text);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
    $$;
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
  await db.query(await readFile("db/migrations/0040_protect_super_admin_membership.sql", "utf8"));
  await db.query(`
    create table public.workspace_notifications(org_id uuid,user_id uuid,kind text,target_id text);
    create table public.support_agents(org_id uuid,user_id uuid,primary key(org_id,user_id),
      foreign key(org_id,user_id) references public.organization_members(org_id,user_id) on delete cascade);
    grant all on public.workspace_notifications,public.support_agents to service_role;
  `);
  await db.query(await readFile("db/migrations/0043_atomic_member_removal.sql", "utf8"));
  await db.query(await readFile("db/migrations/0044_sales_team_visibility.sql", "utf8"));
  for (const id of [actor, target, replacement, collaborator]) {
    await db.query("insert into auth.users(id,email)values($1,$2)", [id, id + "@example.test"]);
  }
  await db.query(
    "insert into public.organizations(id,name,slug,owner_id)values($1,'Test','test',$3),($2,'Other','other',$3)",
    [org, otherOrg, actor],
  );
  for (const workspace of [org, otherOrg]) {
    for (const id of [actor, target, replacement, collaborator]) {
      await db.query(
        "insert into public.organization_members(org_id,user_id,role,joined_at)values($1,$2,$3,now())",
        [workspace, id, id === actor ? "admin" : "sales"],
      );
    }
  }
  await db.query("insert into public.workspace_super_admins(org_id,user_id)values($1,$2)", [
    org,
    actor,
  ]);
  await db.query("update public.organizations set theme=$2 where id=$1", [
    org,
    {
      member_roles: { [target]: "sales" },
      proposal_access: { [target]: true },
      admin_proposal_access: { [target]: false },
      unrelated: { preserve: true },
    },
  ]);
  await db.query(
    "update public.organizations set theme=jsonb_set(theme,'{custom_roles}',$2) where id=$1",
    [
      org,
      JSON.stringify([
        {
          id: "sales",
          baseRole: "sales",
          permissions: [
            "leads.edit",
            "team.view",
            "team.invite",
            "team.manage_roles",
            "api_keys.manage",
          ],
        },
      ]),
    ],
  );
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [target]);
  for (const permission of ["team.view", "team.invite", "team.manage_roles", "api_keys.manage"]) {
    assert.equal(
      (
        await db.query("select public.workspace_has_permission($1,$2) as allowed", [
          org,
          permission,
        ])
      ).rows[0].allowed,
      false,
    );
  }
  assert.equal(
    (await db.query("select public.workspace_has_permission($1,'leads.edit') as allowed", [org]))
      .rows[0].allowed,
    true,
  );
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [actor]);
  assert.equal(
    (await db.query("select public.workspace_has_permission($1,'team.view') as allowed", [org]))
      .rows[0].allowed,
    true,
  );
  await db.query("select set_config('request.jwt.claim.sub','',false)");
  console.log(
    "PASS Sales Team/API permissions are denied despite previously saved grants; work permissions and Super Admin access remain available.",
  );
  const lead = randomUUID(),
    prelead = randomUUID(),
    archived = randomUUID(),
    foreignLead = randomUUID();
  for (const [id, workspace, source, archivedFlag] of [
    [lead, org, "manual", false],
    [prelead, org, "website", false],
    [archived, org, "manual", true],
    [foreignLead, otherOrg, "manual", false],
  ]) {
    await db.query(
      "insert into public.leads(id,org_id,name,email,service_type,source,assigned_to,deleted_at)values($1,$2,'Household',$3,'hvac',$4,$5,$6)",
      [id, workspace, id + "@example.test", source, target, archivedFlag ? new Date() : null],
    );
  }
  const soloTask = randomUUID(),
    sharedTask = randomUUID(),
    doneTask = randomUUID(),
    foreignTask = randomUUID();
  for (const [id, workspace, leadId, ids, status] of [
    [soloTask, org, lead, [target], "open"],
    [sharedTask, org, prelead, [target, collaborator], "open"],
    [doneTask, org, lead, [target], "done"],
    [foreignTask, otherOrg, foreignLead, [target], "open"],
  ]) {
    await db.query(
      "insert into public.lead_tasks(id,org_id,lead_id,title,due_date,assignee_ids,status)values($1,$2,$3,'Follow up',current_date,$4,$5)",
      [id, workspace, leadId, ids, status],
    );
  }
  await db.query(
    "insert into public.organization_invitations(org_id,email,full_name,role_id,invited_by,token_hash,expires_at)values($1,$2,'Recipient','sales',$3,$4,now()+interval '1 day')",
    [org, target + "@example.test", actor, "a".repeat(64)],
  );
  await db.query("insert into public.support_agents values($1,$2)", [org, target]);
  const initial = await preview();
  assert.equal(initial.leadCount, 3);
  assert.equal(initial.preleadCount, 1);
  assert.equal(initial.taskCount, 3);
  assert.equal(initial.openTaskCount, 2);
  await assert.rejects(remove(initial.revision, null), /replacement member/);
  await assert.rejects(remove(initial.revision, target), /active replacement/);
  await assert.rejects(remove("0".repeat(32)), /Assignments changed/);
  await assert.rejects(preview(target), /yourself/);
  await assert.rejects(preview(replacement), /Permission/);
  await assert.rejects(preview(actor, actor), /yourself/);
  await db.query("insert into public.workspace_super_admins(org_id,user_id)values($1,$2)", [
    org,
    target,
  ]);
  await assert.rejects(preview(), /Demote this Super Admin/);
  await db.query("delete from public.workspace_super_admins where org_id=$1 and user_id=$2", [
    org,
    target,
  ]);

  // Fail after transfer updates to verify rollback of every earlier operation.
  await db.query(`create function public.test_abort_removal() returns trigger language plpgsql as $$
    begin raise exception 'Synthetic removal failure'; end; $$;
    create trigger test_abort_removal before delete on public.organization_members
      for each row execute function public.test_abort_removal();`);
  await assert.rejects(remove(initial.revision), /Synthetic removal failure/);
  assert.equal((await preview()).revision, initial.revision);
  assert.equal(
    (
      await db.query(
        "select count(*)::int as n from public.leads where org_id=$1 and assigned_to=$2",
        [org, target],
      )
    ).rows[0].n,
    3,
  );
  assert.equal(
    (
      await db.query(
        "select count(*)::int as n from public.lead_tasks where org_id=$1 and $2=any(assignee_ids)",
        [org, target],
      )
    ).rows[0].n,
    3,
  );
  await db.query(
    "drop trigger test_abort_removal on public.organization_members;drop function public.test_abort_removal()",
  );

  // An assignment changes after preview, forcing another review.
  await db.query("update public.lead_tasks set title='Updated follow up' where id=$1", [soloTask]);
  await assert.rejects(remove(initial.revision), /Assignments changed/);
  const fresh = await preview();
  const result = await remove(fresh.revision);
  assert.deepEqual(result.rows[0].result, { leadsTransferred: 3, tasksTransferred: 3 });
  assert.equal(
    (
      await db.query(
        "select count(*)::int as n from public.leads where org_id=$1 and assigned_to=$2",
        [org, replacement],
      )
    ).rows[0].n,
    3,
  );
  for (const id of [soloTask, doneTask]) {
    assert.deepEqual(
      (await db.query("select assignee_ids from public.lead_tasks where id=$1", [id])).rows[0]
        .assignee_ids,
      [replacement],
    );
  }
  assert.deepEqual(
    new Set(
      (await db.query("select assignee_ids from public.lead_tasks where id=$1", [sharedTask]))
        .rows[0].assignee_ids,
    ),
    new Set([collaborator, replacement]),
  );
  assert.equal(
    (await db.query("select assigned_to from public.leads where id=$1", [foreignLead])).rows[0]
      .assigned_to,
    target,
  );
  assert.equal(
    (await db.query("select count(*)::int as n from auth.users where id=$1", [target])).rows[0].n,
    1,
  );
  assert.equal(
    (
      await db.query(
        "select count(*)::int as n from public.organization_members where org_id=$1 and user_id=$2",
        [org, target],
      )
    ).rows[0].n,
    0,
  );
  assert.equal(
    (
      await db.query(
        "select count(*)::int as n from public.support_agents where org_id=$1 and user_id=$2",
        [org, target],
      )
    ).rows[0].n,
    0,
  );
  assert.equal(
    (
      await db.query(
        "select revoked_at is not null as revoked from public.organization_invitations where org_id=$1",
        [org],
      )
    ).rows[0].revoked,
    true,
  );
  const theme = (await db.query("select theme from public.organizations where id=$1", [org]))
    .rows[0].theme;
  assert.equal(theme.member_roles[target], undefined);
  assert.equal(theme.proposal_access[target], undefined);
  assert.deepEqual(theme.unrelated, { preserve: true });
  await assert.rejects(
    db.query("update public.leads set assigned_to=$2 where id=$1", [lead, target]),
    /active workspace member/,
  );
  await assert.rejects(
    db.query(
      "insert into public.lead_tasks(org_id,lead_id,title,due_date,assignee_ids)values($1,$2,'Race',current_date,$3)",
      [org, lead, [target]],
    ),
    /active members/,
  );
  await db.query("set role authenticated");
  await assert.rejects(
    db.query("select public.member_removal_impact($1,$2,$3)", [org, actor, replacement]),
    { code: "42501" },
  );
  await db.query("reset role");
  assert.equal(
    (
      await db.query(
        "select count(*)::int as n from public.audit_log where org_id=$1 and action='member.removed'",
        [org],
      )
    ).rows[0].n,
    1,
  );
  console.log(
    "PASS transfer of Leads, Pre-Leads, archived work and shared/completed tasks; rollback, stale preview, role protections, Auth preservation and workspace isolation.",
  );

  // Two real sessions: concurrent assignment must wait and then fail after removal.
  const [first, second] = clients.slice(1);
  await first.query("begin");
  const racePreview = await preview(actor, collaborator);
  await first.query("select public.remove_workspace_member($1,$2,$3,$4,$5)", [
    org,
    actor,
    collaborator,
    replacement,
    racePreview.revision,
  ]);
  const pid = (await second.query("select pg_backend_pid() as pid")).rows[0].pid;
  const pending = second
    .query(
      "insert into public.leads(org_id,name,email,service_type,source,assigned_to)values($1,'Race','race@example.test','hvac','manual',$2)",
      [org, collaborator],
    )
    .then(
      () => ({ success: true }),
      (error) => ({ error }),
    );
  let waiting = false;
  for (let i = 0; i < 100 && !waiting; i++) {
    waiting =
      (await db.query("select wait_event_type from pg_stat_activity where pid=$1", [pid])).rows[0]
        ?.wait_event_type === "Lock";
    if (!waiting) await delay(20);
  }
  assert(waiting);
  await first.query("commit");
  assert.match((await pending).error?.message ?? "", /active workspace member/);
  console.log("PASS concurrent assignment cannot restore a removed member as owner.");
  const emptyMember = randomUUID();
  await db.query("insert into auth.users(id,email) values($1,'empty@example.test')", [emptyMember]);
  await db.query(
    "insert into public.organization_members(org_id,user_id,role,joined_at) values($1,$2,'sales',now())",
    [org, emptyMember],
  );
  const emptyPreview = await preview(actor, emptyMember);
  assert.equal(emptyPreview.leadCount + emptyPreview.taskCount, 0);
  await remove(emptyPreview.revision, null, actor, emptyMember);
  assert.equal(
    (
      await db.query(
        "select count(*)::int as n from public.organization_members where org_id=$1 and user_id=$2",
        [org, emptyMember],
      )
    ).rows[0].n,
    0,
  );
  console.log("PASS a member with no assignments can be removed without selecting a replacement.");
} finally {
  for (const client of clients) {
    await client.query("rollback").catch(() => {});
    await client.end();
  }
  if (started) await postgres.stop();
}
