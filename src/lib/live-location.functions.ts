import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { requireOrgMembership } from "./org.server";
import { crmUuid } from "./validation";
import { isValidMassachusettsPosition } from "./field-route";
import { loadActivityProfiles, activityActorProfile } from "./activity-actors.server";

const org = z.object({ orgId: crmUuid() });
const position = z.tuple([z.number(), z.number()]).refine(isValidMassachusettsPosition);
const route = z.object({
  mode: z.enum(["directions", "optimized", "fallback"]),
  coordinates: z.array(position).min(2).max(5000),
  stops: z
    .array(
      z.object({
        point: position,
        followupDue: z.boolean(),
        label: z.string().trim().min(1).max(500).optional(),
      }),
    )
    .max(12),
});
const rows = z.array(
  z.object({
    userId: crmUuid(),
    point: position,
    simulated: z.boolean(),
    updatedAt: z.string(),
    route: route.nullish(),
  }),
);

export const shareSalesLocation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) =>
    org
      .extend({
        sessionId: crmUuid(),
        position: position.nullable(),
        simulated: z.boolean(),
        route: route.nullish(),
      })
      .parse(raw),
  )
  .handler(async ({ data, context }) => {
    const access = await requireOrgMembership(
      context.supabase,
      context.userId,
      data.orgId,
      "inbox.view",
    );
    if (access.role !== "sales") throw new Error("Sales access required.");
    const db = getSupabaseAdmin();
    const args = {
      p_org: data.orgId,
      p_actor: context.userId,
      p_session: data.sessionId,
      p_point: data.position,
      p_simulated: data.simulated,
    };
    let routeUnavailable = false;
    let result =
      data.route === undefined
        ? await db.rpc("crm_live_locations", args)
        : await db.rpc("crm_live_routes", { ...args, p_route: data.route });
    if (result.error?.code === "PGRST202" && data.route !== undefined) {
      routeUnavailable = true;
      result = await db.rpc("crm_live_locations", args);
    }
    const { error } = result;
    if (error?.code === "PGRST202") return { unavailable: true };
    if (error) throw new Error("Could not share location.");
    return { unavailable: false, routeUnavailable };
  });

export const listSalesLocations = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => org.parse(raw))
  .handler(async ({ data, context }) => {
    const access = await requireOrgMembership(
      context.supabase,
      context.userId,
      data.orgId,
      "admin",
    );
    if (!["admin", "super_admin"].includes(access.customRoleId))
      throw new Error("Administrator access required.");
    const db = getSupabaseAdmin();
    const args = { p_org: data.orgId, p_actor: context.userId };
    let result = await db.rpc("crm_live_routes", args);
    if (result.error?.code === "PGRST202") result = await db.rpc("crm_live_locations", args);
    if (result.error?.code === "PGRST202") return { unavailable: true, locations: [] };
    if (result.error) throw new Error("Could not load locations.");
    const locations = rows.parse(result.data);
    const profiles = await loadActivityProfiles(
      db,
      locations.map((x) => x.userId),
    );
    return {
      unavailable: false,
      locations: locations.map((row) => ({
        ...row,
        name: activityActorProfile(profiles, row.userId).name,
      })),
    };
  });

// Keep the tracking list independent of assessor and geometry downloads.
export const listTrackedSalesHomes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) =>
    org.extend({ owner: crmUuid(), page: z.number().int().min(1).default(1) }).parse(raw),
  )
  .handler(async ({ data, context }) => {
    const access = await requireOrgMembership(
      context.supabase,
      context.userId,
      data.orgId,
      "admin",
    );
    if (!["admin", "super_admin"].includes(access.customRoleId))
      throw new Error("Administrator access required.");
    const {
      data: homes,
      count,
      error,
    } = await context.supabase
      .from("leads")
      .select("id,name,address,outreach_status", { count: "exact" })
      .eq("org_id", data.orgId)
      .eq("assigned_to", data.owner)
      .eq("is_prelead", true)
      .is("deleted_at", null)
      .neq("status", "lost")
      .order("address")
      .order("id")
      .range((data.page - 1) * 25, data.page * 25 - 1);
    if (error) throw new Error("Could not load assigned homes.");
    return { homes: homes ?? [], total: count ?? 0 };
  });
