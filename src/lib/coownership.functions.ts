import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { requireOrgMembership } from "./org.server";
import { workspaceCoowners } from "./coownership.server";
import { crmUuid } from "./validation";

const workspace = z.object({ orgId: crmUuid() });
export type OwnershipRequest = {
  id: string;
  requested_by: string;
  target_user_id: string;
  expires_at: string;
};
async function requireCoowner(orgId: string, userId: string) {
  const ownership = await workspaceCoowners(getSupabaseAdmin(), orgId);
  if (!ownership.available) throw new Error("Ownership approvals require migration 0045.");
  if (!ownership.userIds.includes(userId)) throw new Error("Co-owner access required.");
}
function ownershipError(error: { code?: string; message: string } | null) {
  if (!error) return;
  if (error.code === "PGRST202") throw new Error("Ownership approvals require migration 0045.");
  if (["42501", "23514", "P0001"].includes(error.code ?? "")) throw new Error(error.message);
  throw new Error("Could not confirm the ownership change. Refresh Team and try again.");
}

export const getOwnershipRequests = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => workspace.parse(input))
  .handler(async ({ data, context }) => {
    await requireOrgMembership(context.supabase, context.userId, data.orgId, "team.view");
    const ownership = await workspaceCoowners(getSupabaseAdmin(), data.orgId);
    if (!ownership.available) return { unavailable: true, requests: [] as OwnershipRequest[] };
    if (!ownership.userIds.includes(context.userId))
      return { unavailable: false, requests: [] as OwnershipRequest[] };
    const { data: requests, error } = await getSupabaseAdmin()
      .from("ownership_change_requests")
      .select("id,requested_by,target_user_id,expires_at")
      .eq("org_id", data.orgId)
      .eq("status", "pending")
      .gt("expires_at", new Date().toISOString())
      .order("created_at");
    if (error) throw new Error("Could not load ownership requests.");
    return { unavailable: false, requests: (requests ?? []) as OwnershipRequest[] };
  });

export const requestOwnershipStepdown = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => workspace.extend({ targetUserId: crmUuid() }).parse(input))
  .handler(async ({ data, context }) => {
    await requireOrgMembership(context.supabase, context.userId, data.orgId, "team.manage_roles");
    await requireCoowner(data.orgId, context.userId);
    const { error } = await getSupabaseAdmin().rpc("request_coowner_stepdown", {
      p_org: data.orgId,
      p_actor: context.userId,
      p_target: data.targetUserId,
    });
    ownershipError(error);
    return { ok: true };
  });

export const respondOwnershipStepdown = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    workspace
      .extend({
        requestId: crmUuid(),
        decision: z.enum(["approve", "decline", "cancel"]),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await requireOrgMembership(context.supabase, context.userId, data.orgId, "team.manage_roles");
    await requireCoowner(data.orgId, context.userId);
    const { error } = await getSupabaseAdmin().rpc("respond_coowner_stepdown", {
      p_org: data.orgId,
      p_actor: context.userId,
      p_request: data.requestId,
      p_decision: data.decision,
    });
    ownershipError(error);
    return { ok: true };
  });
