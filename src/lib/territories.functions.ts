import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { requireOrgMembership } from "./org.server";
import { getActiveMembersAccess } from "./roles.server";
import { canAssignPreLeadTo } from "./sales-assignment";
import { readTownMapOverview } from "./parcel-town-snapshot.server";
import { resolveHouseholdAssignmentParcels } from "./parcels.server";
import { householdAssignmentEligibility } from "./properties/household";
import { boundarySchema, coordinate, territoryParcels } from "./territories";
import { crmUuid } from "./validation";

const scope = z.object({ orgId: crmUuid(), townId: z.number().int().min(1).max(351) });
const rows = z.array(
  z.object({
    id: crmUuid(),
    name: z.string(),
    owner: crmUuid(),
    revision: z.number(),
    boundary: boundarySchema,
    doors: z.array(
      z.object({ id: crmUuid(), point: coordinate, visited: z.boolean(), available: z.boolean() }),
    ),
  }),
);
export const listTerritories = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => scope.parse(raw))
  .handler(async ({ context, data }) => {
    await requireOrgMembership(context.supabase, context.userId, data.orgId, "inbox.view");
    const result = await getSupabaseAdmin().rpc("crm_list_territories", {
      p_org: data.orgId,
      p_actor: context.userId,
      p_town: data.townId,
    });
    if (result.error?.code === "PGRST202") return null;
    if (result.error) throw new Error("Could not check territory coverage.");
    const territories = rows.parse(result.data);
    const [coverage, catalog] = await Promise.all([
      getSupabaseAdmin().rpc("crm_town_coverage", {
        p_org: data.orgId,
        p_actor: context.userId,
        p_town: data.townId,
      }),
      readTownMapOverview(data.townId).catch(() => null),
    ]);
    if (coverage.error) throw new Error("Could not load town coverage.");
    const assignments = z
      .array(z.object({ key: z.string(), visited: z.boolean(), available: z.boolean() }))
      .parse(coverage.data);
    const locations = new Map(
      catalog?.points
        .filter((p) => p.category === "residential" && p.key)
        .map((p) => [p.key, p.location]),
    );
    const doors = assignments.flatMap(({ key, visited, available }) => {
      const point = locations.get(key);
      return point ? [{ point, visited, available }] : [];
    });
    return {
      territories,
      doors,
      missing: assignments.length - doors.length,
      complete: !!catalog?.complete,
    };
  });

const change = z.discriminatedUnion("action", [
  scope.extend({ action: z.literal("preview"), boundary: boundarySchema }),
  scope.extend({
    action: z.literal("create"),
    boundary: boundarySchema,
    name: z.string().trim().min(1).max(80),
    owner: crmUuid(),
    expected: z.array(z.string().max(250)).min(1).max(100),
  }),
  scope.extend({
    action: z.literal("handoff"),
    id: crmUuid(),
    revision: z.number().int().positive(),
    owner: crmUuid(),
    expected: z.array(crmUuid()).min(1).max(100),
  }),
]);
export type TerritoryChange = z.infer<typeof change>;
function failed(error: { message: string; code: string }) {
  if (error.code === "23505")
    throw new Error("This name or assignment is already in use. Refresh and review.");
  if (error.message === "Preview changed")
    throw new Error("Assignments changed. Review the updated list before saving.");
  if (error.code === "PGRST202") throw new Error("Territories need database update 0062.");
  throw new Error("Could not confirm the territory. Refresh and check assignments.");
}
export const manageTerritory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => change.parse(raw))
  .handler(async ({ context: { supabase, userId }, data }) => {
    await requireOrgMembership(supabase, userId, data.orgId, "admin");
    const common = { p_org: data.orgId, p_actor: userId };
    if (data.action !== "preview") {
      const [rep] = await getActiveMembersAccess(supabase, data.orgId, [data.owner]);
      if (
        !rep ||
        rep.baseRole !== "sales" ||
        !rep.permissions.includes("inbox.view") ||
        !canAssignPreLeadTo(undefined, rep)
      )
        throw new Error("Choose an active salesperson with household access.");
    }
    if (data.action === "handoff") {
      const result = await getSupabaseAdmin().rpc("crm_handoff_territory", {
        ...common,
        p_id: data.id,
        p_revision: data.revision,
        p_owner: data.owner,
        p_expected: data.expected,
      });
      if (result.error) failed(result.error);
      return null;
    }
    const town = await readTownMapOverview(data.townId);
    if (!town?.complete)
      throw new Error(
        "A complete saved town catalog is required. Refresh the town snapshot first.",
      );
    const inside = territoryParcels(data.boundary, town.points);
    const source = await resolveHouseholdAssignmentParcels([...inside.keys()]);
    const properties = [];
    for (const [key, point] of inside) {
      const parcel = source.get(key),
        p = parcel?.properties;
      if (!p || p.key !== key || p.townId !== data.townId || p.category !== "residential")
        throw new Error("A property changed. Refresh the town catalog and try again.");
      if (householdAssignmentEligibility(p) !== "household") continue;
      properties.push({
        key,
        point,
        address: p.address,
        unit: "single",
        snapshot: data.action === "create" ? parcel : undefined,
      });
    }
    const result = await getSupabaseAdmin().rpc("crm_create_territory", {
      ...common,
      p_town: data.townId,
      p_boundary: data.boundary,
      p_properties: properties,
      p_owner: data.action === "create" ? data.owner : null,
      p_name: data.action === "create" ? data.name : null,
      p_expected: data.action === "create" ? data.expected : null,
    });
    if (result.error) failed(result.error);
    const preview = z
      .object({
        id: crmUuid().nullable(),
        keys: z.array(z.string()),
        blocked: z.number(),
        existing: z.number(),
      })
      .parse(result.data);
    const eligible = new Set(preview.keys);
    return {
      ...preview,
      manual: inside.size - properties.length,
      addresses: properties.filter((p) => eligible.has(p.key)).map((p) => p.address),
    };
  });
