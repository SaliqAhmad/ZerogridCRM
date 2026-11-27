import { PGlite } from "./household-sql-check/node_modules/@electric-sql/pglite/dist/index.js";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
try {
  await db.exec("create role anon; create role authenticated; create role service_role bypassrls; create schema storage; create table storage.buckets (id text primary key, name text, public boolean);");
  const migration = readFileSync("db/migrations/0046_town_parcel_snapshots.sql", "utf8");
  await db.exec(migration);
  await db.exec(migration);
  const { rows } = await db.query(`select public from storage.buckets where id='massgis-parcel-snapshots'`);
  assert.equal(rows[0].public, false);
  await db.exec("set role service_role");
  await db.exec(`insert into public.town_parcel_snapshots (town_id,version,chunk_count,record_count,source_revision) values (347,repeat('a',64),2,600,1)`);
  assert.equal((await db.query("select town_id from public.town_parcel_snapshots")).rows[0].town_id, 347);
  await db.exec("reset role; set role authenticated");
  await assert.rejects(db.query("select * from public.town_parcel_snapshots"), /permission denied/);
  console.log("PASS additive migration, private bucket and manifest permissions");
} finally { await db.close(); }
