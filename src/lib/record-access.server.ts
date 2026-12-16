import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { requireOrgMembership, requireOrgMembershipWithTheme, type OrgContext } from "./org.server";
import { seesAllHouseholds } from "./household-sales";

export async function crmReadClient(client: SupabaseClient, userId: string, orgId: string) {
  return crmReadClientForMember(client, await requireOrgMembership(client, userId, orgId));
}

export async function crmReadClientForMember(client: SupabaseClient, access: OrgContext) {
  await requireAssignedCrmAccessReady(client, access);
  return seesAllHouseholds(access) ? getSupabaseAdmin() : client;
}

export async function requireCrmReadAccess(
  client: SupabaseClient,
  userId: string,
  orgId: string,
  requiredAuth?: Parameters<typeof requireOrgMembership>[3],
) {
  const access = await requireOrgMembership(client, userId, orgId, requiredAuth);
  await requireAssignedCrmAccessReady(client, access);
  return access;
}

export async function requireCrmReadAccessWithTheme(
  client: SupabaseClient,
  userId: string,
  orgId: string,
  requiredAuth: Parameters<typeof requireOrgMembership>[3],
) {
  const authorized = await requireOrgMembershipWithTheme(client, userId, orgId, requiredAuth);
  await requireAssignedCrmAccessReady(client, authorized.access);
  return authorized;
}

export async function requireAssignedCrmAccessReady(client: SupabaseClient, access: OrgContext) {
  if (!seesAllHouseholds(access)) {
    const { error } = await client.rpc("crm_access_ready");
    if (error)
      throw new Error(
        "Assigned-household access requires migration 0026. Ask an Admin to complete setup.",
      );
  }
}
export async function requireLeadRecord(
  client: SupabaseClient,
  userId: string,
  orgId: string,
  leadId: string | undefined,
) {
  if (!leadId) throw new Error("A linked, accessible lead is required.");
  const access = await requireOrgMembership(client, userId, orgId);
  await requireLeadRecordForMember(client, access, leadId);
}

/** Use membership already verified for this request. The lead still has to pass RLS and scope checks. */
export async function requireLeadRecordForMember(
  client: SupabaseClient,
  access: OrgContext,
  leadId: string,
) {
  let q = client
    .from("leads")
    .select("id")
    .eq("org_id", access.orgId)
    .eq("id", leadId)
    .is("deleted_at", null);
  if (!seesAllHouseholds(access)) q = q.eq("assigned_to", access.userId);
  const { data, error } = await q.maybeSingle();
  if (error || !data) throw new Error("This CRM record is unavailable or is not assigned to you.");
}
export async function requireEstimateRecord(
  client: SupabaseClient,
  userId: string,
  orgId: string,
  kind: "household" | "intake",
  id: string,
) {
  const reader = await crmReadClient(client, userId, orgId);
  const { data, error } = await reader
    .from(kind === "household" ? "estimate_households" : "property_evaluation_intakes")
    .select("id")
    .eq("org_id", orgId)
    .eq("id", id)
    .maybeSingle();
  if (error || !data) throw new Error("This estimate is unavailable or is not assigned to you.");
}
export async function permittedQuotes<T extends { leadId?: string }>(
  client: SupabaseClient,
  userId: string,
  orgId: string,
  quotes: T[],
) {
  const access = await requireOrgMembership(client, userId, orgId);
  if (seesAllHouseholds(access)) return quotes;
  const ids = [...new Set(quotes.flatMap((q) => (q.leadId ? [q.leadId] : [])))];
  const allowed = new Set<string>();
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await client
      .from("leads")
      .select("id")
      .eq("org_id", orgId)
      .eq("assigned_to", userId)
      .is("deleted_at", null)
      .in("id", ids.slice(i, i + 100));
    if (error) throw new Error("Could not check assigned proposal access.");
    for (const row of data ?? []) allowed.add(row.id);
  }
  return quotes.filter((q) => q.leadId && allowed.has(q.leadId));
}

export async function requireParcelAssignment(
  client: SupabaseClient,
  userId: string,
  orgId: string,
  key: string,
  unit: string,
) {
  const access = await requireCrmReadAccess(client, userId, orgId);
  if (seesAllHouseholds(access)) return;
  const { data, error } = await client
    .from("leads")
    .select("id")
    .eq("org_id", orgId)
    .eq("property_key", key)
    .eq("property_unit", unit)
    .eq("assigned_to", userId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error || !data)
    throw new Error("Ask an Admin to assign this household before estimating it.");
}

export async function requireConversionContact(
  client: SupabaseClient,
  orgId: string,
  leadId: string,
) {
  const { data, error } = await client
    .from("leads")
    .select("email,phone")
    .eq("org_id", orgId)
    .eq("id", leadId)
    .maybeSingle();
  if (error || !data || (!data.email && !data.phone))
    throw new Error("Add an email or phone in household details before moving it to Leads.");
}
