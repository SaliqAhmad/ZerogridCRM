// Install the optional test runtime under tmp, then run this script from the repo root.
// npm install --prefix tmp/intake-pg-runtime --no-save embedded-postgres@18.6.0-beta.19
import EmbeddedPostgres from "../tmp/intake-pg-runtime/node_modules/embedded-postgres/dist/index.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const databaseDir = await mkdtemp(join(tmpdir(), "zerogrid-intake-"));
const postgres = new EmbeddedPostgres({
  databaseDir,
  port: 55442,
  password: randomUUID(),
  postgresFlags: ["-h", "127.0.0.1"],
  persistent: false,
  onLog: () => {},
});
const clients = [];
let started = false;

const org = "11111111-1111-4111-8111-111111111111";
const otherOrg = "22222222-2222-4222-8222-222222222222";
const apiKey = "33333333-3333-4333-8333-333333333333";
const save = async (client, contact, idempotencyKey = null, workspace = org) =>
  (
    await client.query("select public.save_website_inquiry($1,$2,$3,$4,$5) as result", [
      workspace,
      apiKey,
      { name: "Homeowner", service_type: "hvac", ...contact },
      "test",
      idempotencyKey,
    ])
  ).rows[0].result;

try {
  await postgres.initialise();
  await postgres.start();
  started = true;
  for (let i = 0; i < 3; i++) {
    const client = postgres.getPgClient();
    await client.connect();
    clients.push(client);
  }
  const [setup, first, second] = clients;
  await setup.query(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key, raw_user_meta_data jsonb, email text);
    create function auth.uid() returns uuid language sql stable as 'select null::uuid';
    create schema storage;
    create table storage.buckets (
      id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]
    );
    create table storage.objects (bucket_id text, name text);
  `);
  for (const name of [
    "0001_servn_init",
    "0003_leads_owner_qualified",
    "0006_org_theme",
    "0016_prelead_placement",
    "0028_property_explorer_assignment",
    "0039_require_active_lead_owner",
    "0042_atomic_website_intake",
  ]) {
    await setup.query(await readFile(`db/migrations/${name}.sql`, "utf8"));
  }
  await setup.query(
    "insert into public.organizations (id,name,slug) values ($1,'Test','test'),($2,'Other','other')",
    [org, otherOrg],
  );
  await first.query("set role service_role");
  await second.query("set role service_role");
  const secondPid = (await second.query("select pg_backend_pid() as pid")).rows[0].pid;

  async function concurrentSaves(left, right, key = null) {
    await first.query("begin");
    let pending;
    try {
      const created = await save(first, left, key);
      pending = save(second, right, key);
      // Prove the second session reaches the lock before the first commits.
      let waiting = false;
      for (let attempt = 0; attempt < 100 && !waiting; attempt++) {
        const { rows } = await setup.query("select wait_event from pg_stat_activity where pid=$1", [
          secondPid,
        ]);
        waiting = rows[0]?.wait_event === "advisory";
        if (!waiting) await delay(20);
      }
      assert(waiting, "The second transaction did not wait on the first");
      await first.query("commit");
      return [created, await pending];
    } finally {
      await first.query("rollback");
      await pending?.catch(() => {});
    }
  }

  for (const [left, right] of [
    [{ email: "Owner@example.test" }, { email: "owner@example.test" }],
    [{ phone: "(978) 555-0100" }, { phone: "978.555.0100" }],
  ]) {
    const [created, duplicate] = await concurrentSaves(left, right);
    assert.equal(created.status, 201);
    assert.deepEqual(duplicate, {
      status: 200,
      body: { id: created.body.id, duplicate: true },
      replayed: false,
    });
    const { rows } = await setup.query(
      "select event_type from public.lead_activities where lead_id=$1 and event_type in ('lead_created','api_duplicate') order by event_type",
      [created.body.id],
    );
    assert.deepEqual(
      rows.map(({ event_type }) => event_type),
      ["api_duplicate", "lead_created"],
    );
  }
  const [created, replay] = await concurrentSaves(
    { email: "retry@example.test" },
    { email: "different@example.test" },
    "same-submission-key",
  );
  assert.equal(created.status, 201);
  assert.deepEqual(replay, { status: 200, body: created.body, replayed: true });
  const { rows } = await setup.query(
    "select id, is_prelead, status, source, assigned_to from public.leads where org_id=$1",
    [org],
  );
  assert.equal(rows.length, 3, "Each concurrent pair must create exactly one lead");
  assert(
    rows.every(
      (row) =>
        row.is_prelead &&
        row.status === "new" &&
        row.source === "website" &&
        row.assigned_to === null,
    ),
  );
  assert.equal((await save(first, { email: "owner@example.test" }, null, otherOrg)).status, 201);
  await assert.rejects(
    setup.query("set role authenticated; select public.find_duplicate_lead(null,null,null)"),
    { code: "42501" },
  );
  console.log(
    "Concurrent website intake passed for case-insensitive email, formatted phone and idempotent replay.",
  );
} finally {
  await Promise.all(clients.map((client) => client.end()));
  if (started) await postgres.stop();
}
