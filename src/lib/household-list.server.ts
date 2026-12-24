import type { SupabaseClient } from "@supabase/supabase-js";
import {
  HOUSEHOLD_LIST_PAGE_SIZE,
  streetOrderedHouseholdPage,
  type HouseholdAddressKey,
  type HouseholdListOrder,
  type HouseholdStreetGroup,
} from "./household-street-order";
import type { OutreachStatus } from "./household-sales";

export type HouseholdListFilter = {
  orgId: string;
  userId: string;
  broad: boolean;
  page: number;
  order: HouseholdListOrder;
  search: string;
  owner?: string | undefined;
  status?: OutreachStatus | "converted" | undefined;
  record?: string | undefined;
};
type BaseHouseholdRow = HouseholdAddressKey & {
  name: string;
  email: string | null;
  phone: string | null;
  assigned_to: string | null;
  outreach_status: OutreachStatus;
  is_prelead: boolean;
  created_at: string;
  status: string;
  source: string | null;
  notes: string | null;
};
type HouseholdListRow = BaseHouseholdRow & { streetGroup: HouseholdStreetGroup | null };
type HouseholdListPage = { unavailable: boolean; total: number; rows: HouseholdListRow[] };

const ROW_COLUMNS =
  "id,name,address,email,phone,assigned_to,outreach_status,is_prelead,property_key,property_unit,created_at,status,source,notes";
const KEY_COLUMNS = "id,address,property_key,property_unit";
const INDEX_BATCH_SIZE = 1000;

export function householdSearchPattern(search: string) {
  const pattern = "%" + search.replace(/[\\%_]/g, "\\$&") + "%";
  const quoted = '"' + pattern.replace(/[\\"]/g, "\\$&") + '"';
  return (
    "name.ilike." +
    quoted +
    ",address.ilike." +
    quoted +
    ",email.ilike." +
    quoted +
    ",phone.ilike." +
    quoted
  );
}

// Apply exactly the same authorized scope and filters to every index and detail query.
function scopedHouseholds(
  client: SupabaseClient,
  filter: HouseholdListFilter,
  columns: string,
  count = false,
) {
  let q = client
    .from("leads")
    .select(columns, count ? { count: "exact" } : undefined)
    .eq("org_id", filter.orgId)
    .is("deleted_at", null)
    .neq("status", "lost");
  if (!filter.broad) q = q.eq("assigned_to", filter.userId);
  else if (filter.owner === "unassigned") q = q.is("assigned_to", null);
  else if (filter.owner) q = q.eq("assigned_to", filter.owner);
  if (filter.record) q = q.eq("id", filter.record);
  else if (filter.status === "converted") q = q.eq("is_prelead", false);
  else if (filter.status) q = q.eq("outreach_status", filter.status);
  if (filter.search) q = q.or(householdSearchPattern(filter.search));
  return q;
}

const unavailable = (): HouseholdListPage => ({ unavailable: true, total: 0, rows: [] });
const missingColumn = (error: { code?: string } | null | undefined) =>
  error?.code === "42703" || error?.code === "PGRST204";

/**
 * The default street view reads only address/identity keys across the authorized result,
 * not contact data or notes for every household. Sort all keys before choosing the page,
 * then hydrate just 25 records with the same user-scoped filters. Stable ID keyset batches
 * avoid the API's row limit and avoid offset duplication on changes. No schema migration.
 */
export async function readHouseholdListPage(
  client: SupabaseClient,
  filter: HouseholdListFilter,
): Promise<HouseholdListPage> {
  if (filter.order === "newest" || filter.record) {
    const start = (filter.page - 1) * HOUSEHOLD_LIST_PAGE_SIZE;
    const result = await scopedHouseholds(client, filter, ROW_COLUMNS, true)
      .order("created_at", { ascending: false })
      .order("id")
      .range(start, start + HOUSEHOLD_LIST_PAGE_SIZE - 1);
    if (missingColumn(result.error)) return unavailable();
    if (result.error) throw new Error("Could not load assigned households.");
    const rows = (result.data ?? []) as unknown as BaseHouseholdRow[];
    const groups =
      filter.order === "street"
        ? new Map(streetOrderedHouseholdPage(rows, 1).page.map((row) => [row.id, row.streetGroup]))
        : new Map<string, HouseholdStreetGroup>();
    return {
      unavailable: false,
      total: result.count ?? 0,
      rows: rows.map((row) => ({ ...row, streetGroup: groups.get(row.id) ?? null })),
    };
  }

  const keys: HouseholdAddressKey[] = [];
  let cursor: string | undefined;
  for (;;) {
    let query = scopedHouseholds(client, filter, KEY_COLUMNS).order("id").limit(INDEX_BATCH_SIZE);
    if (cursor) query = query.gt("id", cursor);
    const result = await query;
    if (missingColumn(result.error)) return unavailable();
    if (result.error) throw new Error("Could not load assigned household street order.");
    const batch = (result.data ?? []) as unknown as HouseholdAddressKey[];
    keys.push(...batch);
    if (!batch.length) break;
    const next = batch[batch.length - 1]?.id;
    if (!next || next === cursor) throw new Error("Could not complete household street order.");
    cursor = next;
  }
  const { page, total } = streetOrderedHouseholdPage(keys, filter.page);
  if (page.length === 0) return { unavailable: false, total, rows: [] };
  const result = await scopedHouseholds(client, filter, ROW_COLUMNS).in(
    "id",
    page.map((row) => row.id),
  );
  if (missingColumn(result.error)) return unavailable();
  if (result.error) throw new Error("Could not load assigned households.");
  const byId = new Map(
    ((result.data ?? []) as unknown as BaseHouseholdRow[]).map((row) => [row.id, row]),
  );
  return {
    unavailable: false,
    total,
    rows: page.flatMap(({ id, streetGroup }) => {
      const row = byId.get(id);
      return row ? [{ ...row, streetGroup }] : [];
    }),
  };
}
