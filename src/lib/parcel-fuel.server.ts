import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import type { AssessorResult } from "./assessor";
import { assessorFuel, type FuelObservation } from "./parcel-fuel";

const unavailable = (code?: string) => code === "42P01" || code === "PGRST205";

export async function readParcelFuels(keys: string[]) {
  if (!keys.length) return { rows: [] as FuelObservation[], unavailable: false };
  const { data, error } = await getSupabaseAdmin()
    .rpc("get_parcel_heating_fuel", { p_keys: keys })
    .range(0, keys.length - 1);
  if (unavailable(error?.code) || error?.code === "PGRST202")
    return { rows: [] as FuelObservation[], unavailable: true };
  if (error) throw new Error("Could not load recorded heating fuel.");
  return { rows: (data ?? []) as FuelObservation[], unavailable: false };
}

export async function readTownParcelFuels(townId: number) {
  const rows: FuelObservation[] = [];
  const admin = getSupabaseAdmin();
  const pageSize = 1000;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await admin
      .from("parcel_heating_fuel")
      .select("parcel_key,fuel,source_url,checked_at")
      .like("parcel_key", `[${townId},%`)
      .order("parcel_key")
      .range(offset, offset + pageSize - 1);
    if (unavailable(error?.code)) return { rows: [], unavailable: true };
    if (error) throw new Error("Could not load recorded town heating fuel.");
    rows.push(...(data as FuelObservation[]));
    if (data.length < pageSize) return { rows, unavailable: false };
  }
}

export async function storeParcelFuels(rows: FuelObservation[]) {
  if (!rows.length) return;
  const { error } = await getSupabaseAdmin().from("parcel_heating_fuel").upsert(rows);
  if (error && !unavailable(error.code)) throw new Error("Could not save the heating fuel checks.");
}

export function parcelFuelObservation(key: string, result: AssessorResult): FuelObservation | null {
  // Keep a prior observation when the source is temporarily unreachable.
  if (result.status === "unavailable") return null;
  return {
    parcel_key: key,
    fuel: assessorFuel(result),
    source_url: result.status === "found" ? result.record.url : null,
    checked_at: result.status === "found" ? result.record.retrievedAt : new Date().toISOString(),
  };
}
