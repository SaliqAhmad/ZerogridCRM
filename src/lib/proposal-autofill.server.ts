import type { SupabaseClient } from "@supabase/supabase-js";
import { readParcelFuels } from "./parcel-fuel.server";

function normalize(value: unknown) {
  return typeof value === "string" ? value.trim().toLowerCase().replace(/[-_]+/g, " ") : "";
}

function proposalFuel(value: unknown): "oil" | "gas" | "propane" | "electric" | null {
  switch (normalize(value)) {
    case "natural gas": case "gas": return "gas";
    case "fuel oil": case "heating oil": case "oil": return "oil";
    case "electricity": case "electric": return "electric";
    case "propane": return "propane";
    default: return null;
  }
}

export async function proposalAutofill(db: SupabaseClient, orgId: string, leadId: string, notes: string | null) {
  const tags = [...(notes ?? "").matchAll(/\[System Interest:\s*([^\]]+)\]/gi)];
  const choices = new Set(tags.map((tag) => normalize(tag[1])));
  const interest = choices.size === 1 ? [...choices][0] ?? "" : "";
  const option = interest === "dual fuel" ? "dual_fuel" as const :
    ["full electric", "all electric"].includes(interest) ? "full_electric" as const : null;

  const { data: lead } = await db.from("leads").select("property_key,property_unit")
    .eq("org_id", orgId).eq("id", leadId).maybeSingle();
  const columns = "id,parcel_key,latest_version";
  const households = () => db.from("estimate_households").select(columns)
    .eq("org_id", orgId).is("archived_at", null);
  const { data: linked } = await households().eq("evaluation_lead_id", leadId).limit(2);
  let household = linked?.length === 1 ? linked[0] : null;
  if (!linked?.length && lead?.property_key && lead.property_unit != null) {
    const result = await households().eq("parcel_key", lead.property_key)
      .eq("unit_key", lead.property_unit).maybeSingle();
    household = result.data;
  }
  if (household?.latest_version) {
    const { data } = await db.from("household_estimate_versions").select("payload")
      .eq("org_id", orgId).eq("household_id", household.id).eq("version", household.latest_version).maybeSingle();
    const saved = data?.payload;
    const fuel = saved?.inputs?.existingHeating?.fuel ?? saved?.corrections?.fuel ?? saved?.reportedHeating?.fuel;
    if (fuel) return { fuel: proposalFuel(fuel), option };
  }
  const key = household?.parcel_key ?? lead?.property_key;
  const observation = key ? await readParcelFuels([key]).catch(() => null) : null;
  return { fuel: proposalFuel(observation?.rows.find((row) => row.parcel_key === key)?.fuel), option };
}
