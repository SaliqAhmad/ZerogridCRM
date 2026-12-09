// Uses the optional PGlite runtime documented in docs/household-sales-release.md.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PGlite } from "../tmp/household-sql-check/node_modules/@electric-sql/pglite/dist/index.js";
import { pgcrypto } from "../tmp/household-sql-check/node_modules/@electric-sql/pglite/dist/contrib/pgcrypto.js";
import { pg_trgm } from "../tmp/household-sql-check/node_modules/@electric-sql/pglite/dist/contrib/pg_trgm.js";

const db = new PGlite({ extensions: { pgcrypto, pg_trgm } });
const readMigration = (name) =>
  readFile(new URL("../db/migrations/" + name + ".sql", import.meta.url), "utf8");
const applyMigration = async (name) => db.exec(await readMigration(name));
const org = randomUUID();
const superAdmin = randomUUID();
const manager = randomUUID();
const viewer = randomUUID();
const sales = randomUUID();
const admin = randomUUID();
const customAdmin = randomUUID();
const ownLead = randomUUID();
const otherLead = randomUUID();
const memberRoles = {
  [manager]: "manager",
  [viewer]: "viewer",
  [admin]: "viewer",
  [customAdmin]: "custom_admin",
};
const customAdminRole = { id: "custom_admin", baseRole: "admin" };

try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql stable
      as $$select nullif(current_setting('request.uid',true),'')::uuid$$;
    create function auth.role() returns text language sql stable
      as $$select current_setting('request.role',true)$$;
    create schema storage;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(bucket_id text,name text);
    grant usage on schema auth to authenticated;
  `);
  for (const name of [
    "0001_servn_init",
    "0003_leads_owner_qualified",
    "0004_lead_tasks",
    "0006_custom_roles_and_permissions",
    "0006_org_theme",
    "0008_manual_team_invitations",
    "0009_property_prospects",
    "0010_household_estimates",
    "0011_workspace_chat",
    "0013_chat_message_actions",
    "0015_task_assignees",
    "0016_prelead_placement",
    "0017_property_evaluations",
    "0018_evaluation_actions",
    "0020_workspace_notifications",
  ])
    await applyMigration(name);
  const superAdminMigration = await readMigration("0024_super_admin_financial_access");
  await db.exec(superAdminMigration.split("-- Bootstrap only")[0] + "commit;");
  for (const name of [
    "0041_team_admin_boundaries",
    "0026_household_sales_access",
    "0027_crm_bulk_actions",
    "0028_property_explorer_assignment",
    "0052_allow_super_admin_prelead_owners",
    "0057_optional_task_deadlines",
  ])
    await applyMigration(name);
  const taskMigration = await readMigration("0048_standalone_tasks_and_dev_keys");
  await db.exec(
    taskMigration.split("create or replace view public.workspace_notification_feed")[0] + "commit;",
  );

  await db.query(
    "insert into organizations(id,name,slug,theme) values ($1,'Fixture','fixture',$2)",
    [
      org,
      {
        logo: "keep",
        member_roles: memberRoles,
        custom_roles: [{ id: "manager", baseRole: "admin" }, customAdminRole, { id: "viewer" }],
      },
    ],
  );
  for (const [user, role] of [
    [superAdmin, "admin"],
    [admin, "admin"],
    [manager, "sales"],
    [viewer, "sales"],
    [sales, "sales"],
    [customAdmin, "sales"],
  ]) {
    await db.query("insert into auth.users(id,email) values($1,$2)", [
      user,
      user + "@example.test",
    ]);
    await db.query(
      "insert into organization_members(org_id,user_id,role,joined_at) values($1,$2,$3,now())",
      [org, user, role],
    );
  }
  await db.query("insert into workspace_super_admins(org_id,user_id) values ($1,$2)", [
    org,
    superAdmin,
  ]);
  await db.query(
    "insert into organization_roles(id,org_id,name) values ('manager',$1,'Manager'),('viewer',$1,'Viewer'),('custom',$1,'Custom')",
    [org],
  );
  for (const [index, role, accepted] of [
    [1, "manager", false],
    [2, "viewer", true],
    [3, "sales", false],
    [4, "viewer", false],
  ]) {
    await db.query(
      `
      insert into organization_invitations(org_id,email,full_name,role_id,invited_by,token_hash,expires_at,accepted_at)
      values($1,$2,'Fixture',$3,$4,$5,now()+interval '1 day',case when $6 then now() end)
    `,
      [
        org,
        "invite" + index + "@example.test",
        role,
        superAdmin,
        String(index).repeat(64),
        accepted,
      ],
    );
  }
  await db.exec("select set_config('request.role','service_role',false)");
  for (const [id, owner] of [
    [ownLead, manager],
    [otherLead, sales],
  ]) {
    await db.query(
      "insert into leads(id,org_id,assigned_to,name,email,service_type) values($1,$2,$3,'Fixture','lead@example.test','hvac')",
      [id, org, owner],
    );
  }

  const checkAccess = async (user) => {
    await db.query("select set_config('request.uid',$1,false)", [user]);
    await db.exec("set role authenticated");
    try {
      const {
        rows: [access],
      } = await db.query(
        `
        select crm_all_households($1) as all_households,
          workspace_has_permission($1,'team.invite') as invite,
          workspace_has_permission($1,'leads.edit') as edit
      `,
        [org],
      );
      const { rows } = await db.query("select id from leads where org_id=$1 order by id", [org]);
      return { ...access, leads: rows.map(({ id }) => id) };
    } finally {
      await db.exec("reset role");
    }
  };

  assert.equal((await checkAccess(manager)).all_households, true);
  const retirement = "0058_retire_manager_and_viewer_roles";
  await applyMigration(retirement);
  await applyMigration(retirement);

  assert.deepEqual(
    (await db.query("select theme from organizations where id=$1", [org])).rows[0].theme,
    {
      logo: "keep",
      member_roles: { [customAdmin]: "custom_admin" },
      custom_roles: [customAdminRole],
    },
  );
  assert.deepEqual((await db.query("select id from organization_roles")).rows, [{ id: "custom" }]);
  assert.deepEqual(
    (
      await db.query(
        "select role_id, revoked_at is not null as revoked, accepted_at is not null as accepted from organization_invitations order by token_hash",
      )
    ).rows,
    [
      { role_id: "manager", revoked: true, accepted: false },
      { role_id: "viewer", revoked: false, accepted: true },
      { role_id: "sales", revoked: false, accepted: false },
      { role_id: "viewer", revoked: true, accepted: false },
    ],
  );
  assert.deepEqual(await checkAccess(manager), {
    all_households: false,
    invite: false,
    edit: true,
    leads: [ownLead],
  });
  assert.deepEqual(await checkAccess(viewer), {
    all_households: false,
    invite: false,
    edit: true,
    leads: [],
  });
  for (const user of [admin, superAdmin, customAdmin]) {
    assert.deepEqual(await checkAccess(user), {
      all_households: true,
      invite: true,
      edit: true,
      leads: [ownLead, otherLead].sort(),
    });
  }

  await assert.rejects(
    db.query("select set_workspace_member_role($1,$2,$3,'viewer')", [org, superAdmin, sales]),
    /Role not found/,
  );
  await assert.rejects(
    db.query("update organizations set theme = $2 where id = $1", [
      org,
      { member_roles: memberRoles },
    ]),
    /organizations_no_retired_roles/,
  );
  await assert.rejects(
    db.query("update organization_invitations set revoked_at = null where role_id = 'manager'"),
    /organization_invitations_no_retired_role/,
  );
  await assert.rejects(
    db.query("update organization_roles set id='viewer' where id='custom'"),
    /organization_roles_no_retired_ids/,
  );
  assert.equal(
    (await db.query("select crm_actor_all($1,$2) as allowed", [org, manager])).rows[0].allowed,
    false,
  );
  await db.query("select set_config('request.uid',$1,false)", [manager]);
  assert.deepEqual((await db.query("select user_id from crm_sales_performance($1)", [org])).rows, [
    { user_id: manager },
  ]);
  await db.query("select crm_assign_households($1,$2,$3,$4,'[]')", [
    org,
    superAdmin,
    viewer,
    [otherLead],
  ]);
  assert.deepEqual((await checkAccess(viewer)).leads, [otherLead]);
  console.log(
    "Migration 0058: replay, role and invitation cleanup, role reintroduction guards, and workspace permissions passed.",
  );

  const ownTask = randomUUID();
  const sharedTask = randomUUID();
  const teammateTask = randomUUID();
  const unassignedTask = randomUUID();
  for (const [id, leadId, assignees] of [
    [ownTask, ownLead, [manager]],
    [sharedTask, otherLead, [viewer, manager]],
    [teammateTask, ownLead, [viewer]],
    [unassignedTask, null, []],
  ]) {
    await db.query(
      "insert into lead_tasks(id,org_id,lead_id,title,assignee_ids,created_by) values($1,$2,$3,'Fixture task',$4,$5)",
      [id, org, leadId, assignees, manager],
    );
  }
  await db.query(
    "insert into lead_activities(org_id,lead_id,actor_id,event_type,description) values($1,$2,$3,'task_created','Teammate task'),($1,$2,$3,'status_changed','Lead progress')",
    [org, ownLead, admin],
  );

  async function taskQueryAs(user, query, params = []) {
    await db.query("select set_config('request.uid',$1,false)", [user]);
    await db.exec(
      "select set_config('request.role','authenticated',false); set role authenticated",
    );
    try {
      return (await db.query(query, params)).rows;
    } finally {
      await db.exec("reset role; select set_config('request.role','service_role',false)");
    }
  }

  const taskIdsAs = async (user) =>
    (await taskQueryAs(user, "select id from lead_tasks order by id")).map(({ id }) => id);

  assert((await taskIdsAs(manager)).includes(teammateTask));
  const taskScope = "0059_personal_sales_tasks";
  await applyMigration(taskScope);
  await applyMigration(taskScope);

  assert.deepEqual(await taskIdsAs(manager), [ownTask, sharedTask].sort());
  for (const user of [admin, superAdmin]) {
    assert.deepEqual(
      await taskIdsAs(user),
      [ownTask, sharedTask, teammateTask, unassignedTask].sort(),
    );
  }
  const complete = "update lead_tasks set status='done' where id=$1 returning id";
  assert.deepEqual(await taskQueryAs(manager, complete, [teammateTask]), []);
  assert.deepEqual(await taskQueryAs(manager, complete, [sharedTask]), [{ id: sharedTask }]);
  const remove = "delete from lead_tasks where id=$1 returning id";
  assert.deepEqual(await taskQueryAs(manager, remove, [teammateTask]), []);
  assert.deepEqual(await taskQueryAs(manager, remove, [ownTask]), [{ id: ownTask }]);
  const history =
    "select event_type from lead_activities where lead_id=$1 and event_type in ('task_created','status_changed') order by event_type";
  assert.deepEqual(await taskQueryAs(manager, history, [ownLead]), [
    { event_type: "status_changed" },
  ]);
  assert.deepEqual(await taskQueryAs(admin, history, [ownLead]), [
    { event_type: "status_changed" },
    { event_type: "task_created" },
  ]);
  console.log(
    "Migration 0059: Sales task reads, shared assignments, writes, and activity privacy passed.",
  );
} finally {
  await db.close();
}
