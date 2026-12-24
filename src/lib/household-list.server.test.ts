import { expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { readHouseholdListPage, type HouseholdListFilter } from "./household-list.server";

type RecordData = Record<string, string | boolean | null>;
function row(id: string, number: number, owner: string | null = "rep", extra: RecordData = {}) {
  return {
    id,
    org_id: "org",
    address: number + " Main St",
    property_key: JSON.stringify([160, "plot-" + id, "record-" + id]),
    property_unit: "single",
    name: "Synthetic " + id,
    email: null,
    phone: null,
    assigned_to: owner,
    outreach_status: "contacted",
    is_prelead: true,
    created_at: "2026-12-01",
    status: "new",
    source: "property-explorer",
    notes: null,
    deleted_at: null,
    ...extra,
  };
}

function fixture(records: RecordData[]) {
  const calls: { columns: string; filters: Record<string, unknown>; orders: string[] }[] = [];
  const client = {
    from(table: string) {
      expect(table).toBe("leads");
      return {
        select(columns: string, options?: { count?: string }) {
          let rows = [...records],
            start = 0,
            end = Infinity;
          const filters: Record<string, unknown> = {},
            orders: { key: string; asc: boolean }[] = [];
          const call = { columns, filters, orders: [] as string[] };
          calls.push(call);
          const chain = {
            eq(key: string, value: unknown) {
              filters[key] = value;
              rows = rows.filter((row) => row[key] === value);
              return chain;
            },
            is(key: string, value: unknown) {
              filters[key] = value;
              rows = rows.filter((row) => row[key] === value);
              return chain;
            },
            neq(key: string, value: unknown) {
              filters["not:" + key] = value;
              rows = rows.filter((row) => row[key] !== value);
              return chain;
            },
            or(pattern: string) {
              filters["search"] = pattern;
              const search = pattern.match(/%([^%]+)%/)?.[1]?.toLowerCase() ?? "";
              rows = rows.filter((row) =>
                [row["address"], row["name"], row["email"], row["phone"]].some((x) =>
                  String(x ?? "")
                    .toLowerCase()
                    .includes(search),
                ),
              );
              return chain;
            },
            gt(key: string, value: string) {
              filters["gt:" + key] = value;
              rows = rows.filter((row) => String(row[key]) > value);
              return chain;
            },
            in(key: string, values: string[]) {
              filters["in:" + key] = values;
              rows = rows.filter((row) => values.includes(String(row[key])));
              return chain;
            },
            order(key: string, opts?: { ascending?: boolean }) {
              orders.push({ key, asc: opts?.ascending !== false });
              call.orders.push(key);
              return chain;
            },
            limit(n: number) {
              end = n;
              return chain;
            },
            range(a: number, b: number) {
              start = a;
              end = b + 1;
              return chain;
            },
            then(resolve: (result: unknown) => unknown) {
              const sorted = rows.sort((a, b) => {
                for (const { key, asc } of orders) {
                  const x = String(a[key] ?? ""),
                    y = String(b[key] ?? "");
                  if (x !== y) return (x < y ? -1 : 1) * (asc ? 1 : -1);
                }
                return 0;
              });
              const data = sorted
                .slice(start, end)
                .map((row) => Object.fromEntries(columns.split(",").map((key) => [key, row[key]])));
              return Promise.resolve({
                data,
                error: null,
                count: options?.count === "exact" ? rows.length : null,
              }).then(resolve);
            },
          };
          return chain;
        },
      };
    },
  } as unknown as SupabaseClient;
  return { client, calls };
}
const filter: HouseholdListFilter = {
  orgId: "org",
  userId: "rep",
  broad: false,
  page: 1,
  order: "street",
  search: "",
};

it("sorts across database index batches before hydration and preserves Sales visibility regardless of requested owner", async () => {
  const records = Array.from({ length: 1020 }, (_, i) =>
    row("id-" + String(i + 1).padStart(4, "0"), 1020 - i),
  );
  records.push(
    row("other", 1, "another"),
    row("unassigned", 1, null),
    row("deleted", 1, "rep", { deleted_at: "2026-12-22" }),
    row("lost", 1, "rep", { status: "lost" }),
    row("outside", 1, "rep", { org_id: "other" }),
  );
  const { client, calls } = fixture(records);
  const result = await readHouseholdListPage(client, { ...filter, page: 2, owner: "another" });
  expect(result.total).toBe(1020);
  expect(result.rows).toHaveLength(25);
  expect(result.rows[0]?.address).toBe("26 Main St");
  expect(result.rows.at(-1)?.address).toBe("50 Main St");
  expect(result.rows[0]?.streetGroup?.total).toBe(1020);
  expect(result.rows.every((row) => row.assigned_to === "rep")).toBe(true);
  expect(calls).toHaveLength(4);
  expect(
    calls.slice(0, 3).every((call) => call.columns === "id,address,property_key,property_unit"),
  ).toBe(true);
  expect(calls[3]?.filters["in:id"]).toHaveLength(25);
  expect(
    calls.every(
      (call) =>
        call.filters["assigned_to"] === "rep" &&
        call.filters["org_id"] === "org" &&
        call.filters["deleted_at"] === null &&
        call.filters["not:status"] === "lost",
    ),
  ).toBe(true);
});

it("scopes admin/all/owner/unassigned and status or search consistently on index and detail reads", async () => {
  const records = [
    row("r1", 100, "rep"),
    row("r2", 2, "another"),
    row("r3", 10, null),
    row("r4", 3, "another", { outreach_status: "visited" }),
    row("r5", 5, "another", { address: "5 Cedar Street" }),
    row("r6", 1, "rep", { is_prelead: false }),
  ];
  const { client, calls } = fixture(records);
  const all = await readHouseholdListPage(client, { ...filter, broad: true });
  expect(all.total).toBe(6);
  expect(all.rows.map((row) => row.id)).toEqual(["r5", "r6", "r2", "r4", "r3", "r1"]);
  const assigned = await readHouseholdListPage(client, {
    ...filter,
    broad: true,
    owner: "another",
    status: "contacted",
    search: "Main",
  });
  expect(assigned.rows.map((row) => row.id)).toEqual(["r2"]);
  expect(
    calls
      .slice(-2)
      .every(
        (call) =>
          call.filters["assigned_to"] === "another" &&
          call.filters["outreach_status"] === "contacted" &&
          Boolean(call.filters["search"]),
      ),
  ).toBe(true);
  const unassigned = await readHouseholdListPage(client, {
    ...filter,
    broad: true,
    owner: "unassigned",
  });
  expect(unassigned.rows.map((row) => row.id)).toEqual(["r3"]);
  const converted = await readHouseholdListPage(client, {
    ...filter,
    broad: true,
    status: "converted",
  });
  expect(converted.rows.map((row) => row.id)).toEqual(["r6"]);
  const direct = await readHouseholdListPage(client, { ...filter, record: "r2" });
  expect(direct.rows).toEqual([]);
});

it("retains newest-added server ordering and no grouping when selected", async () => {
  const { client, calls } = fixture([
    row("older", 1, "rep", { created_at: "2026-12-01" }),
    row("newer", 100, "rep", { created_at: "2026-12-22" }),
  ]);
  const result = await readHouseholdListPage(client, { ...filter, order: "newest" });
  expect(result.rows.map((row) => row.id)).toEqual(["newer", "older"]);
  expect(result.rows.every((row) => row.streetGroup === null)).toBe(true);
  expect(calls).toHaveLength(1);
  expect(calls[0]?.orders).toEqual(["created_at", "id"]);
});
