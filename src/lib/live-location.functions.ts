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
const rows = z.array(
  z.object({ userId: crmUuid(), point: position, simulated: z.boolean(), updatedAt: z.string() }),
);

export const shareSalesLocation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) =>
    org
      .extend({ sessionId: crmUuid(), position: position.nullable(), simulated: z.boolean() })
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
    const { error } = await getSupabaseAdmin().rpc("crm_live_locations", {
      p_org: data.orgId,
      p_actor: context.userId,
      p_session: data.sessionId,
      p_point: data.position,
      p_simulated: data.simulated,
    });
    if (error?.code === "PGRST202") return { unavailable: true };
    if (error) throw new Error("Could not share location.");
    return { unavailable: false };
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
    const result = await db.rpc("crm_live_locations", {
      p_org: data.orgId,
      p_actor: context.userId,
    });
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
