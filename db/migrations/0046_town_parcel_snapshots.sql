begin;

create table if not exists public.town_parcel_snapshots (
  town_id integer primary key check (town_id between 1 and 351),
  version text not null check (version ~ '^[a-f0-9]{64}$'),
  chunk_count integer not null check (chunk_count > 0),
  record_count integer not null check (record_count > 0),
  source_revision bigint not null check (source_revision > 0),
  fiscal_year_min integer,
  fiscal_year_max integer,
  published_at timestamptz not null default now(),
  checked_at timestamptz not null default now()
);

alter table public.town_parcel_snapshots enable row level security;
revoke all on table public.town_parcel_snapshots from public, anon, authenticated;
grant select, insert, update on table public.town_parcel_snapshots to service_role;

insert into storage.buckets (id, name, public)
values ('massgis-parcel-snapshots', 'massgis-parcel-snapshots', false)
on conflict (id) do update set public = false;

commit;
