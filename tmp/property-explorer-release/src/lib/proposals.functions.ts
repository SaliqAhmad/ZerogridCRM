import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requireOrgMembership } from "@/lib/org.server";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import {
  getOrgProposalSettings,
  saveOrgProposalSettings,
  getOrgProposalCatalog,
  addCustomEquipment,
  updateCatalogItem,
  deleteCatalogItem,
  getOrgProposals,
  getOrgProposalById,
  saveOrgProposal,
  deleteOrgProposal,
} from "@/lib/proposals.server";
import { getOrgAccessConfig, saveOrgAccessConfig } from "@/lib/roles.server";
import type { Equipment, Quote, Settings } from "@/lib/proposals/types";

export const getProposalSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ orgId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }): Promise<Settings> => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "proposals.view");
    const admin = getSupabaseAdmin();
    return getOrgProposalSettings(admin, data.orgId);
  });

export const saveProposalSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        orgId: z.string().uuid(),
        settings: z.record(z.unknown()),
      })
      .parse(input),
  )
  .handler(async ({ data, context }): Promise<Settings> => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "proposals.manage_catalog");
    const admin = getSupabaseAdmin();
    return saveOrgProposalSettings(admin, data.orgId, data.settings as Partial<Settings>);
  });

export const getProposalCatalog = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ orgId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "proposals.view");
    const admin = getSupabaseAdmin();
    return getOrgProposalCatalog(admin, data.orgId);
  });

export const createEquipment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        orgId: z.string().uuid(),
        item: z.object({
          brand: z.string().min(1, "Brand required"),
          category: z.string().min(1, "Category required"),
          model: z.string().min(1, "Model required"),
          description: z.string().default(""),
          btu: z.number().nonnegative().optional(),
          list: z.number().nonnegative(),
          cost: z.number().nonnegative(),
        }),
      })
      .parse(input),
  )
  .handler(async ({ data, context }): Promise<Equipment> => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "proposals.manage_catalog");
    const admin = getSupabaseAdmin();
    return addCustomEquipment(admin, data.orgId, { ...data.item, btu: data.item.btu ?? null });
  });

export const updateEquipment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        orgId: z.string().uuid(),
        itemId: z.string().min(1),
        patch: z.record(z.unknown()),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "proposals.manage_catalog");
    const admin = getSupabaseAdmin();
    await updateCatalogItem(admin, data.orgId, data.itemId, data.patch as Partial<Equipment>);
    return { success: true };
  });

export const deleteEquipment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        orgId: z.string().uuid(),
        itemId: z.string().min(1),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "proposals.manage_catalog");
    const admin = getSupabaseAdmin();
    await deleteCatalogItem(admin, data.orgId, data.itemId);
    return { success: true };
  });

export const listProposals = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ orgId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }): Promise<Quote[]> => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "proposals.view");
    const admin = getSupabaseAdmin();
    return getOrgProposals(admin, data.orgId);
  });

export const getProposal = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        orgId: z.string().uuid(),
        proposalId: z.string().min(1),
      })
      .parse(input),
  )
  .handler(async ({ data, context }): Promise<Quote | null> => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "proposals.view");
    const admin = getSupabaseAdmin();
    return getOrgProposalById(admin, data.orgId, data.proposalId);
  });

export const saveProposal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        orgId: z.string().uuid(),
        quote: z.record(z.unknown()),
      })
      .parse(input),
  )
  .handler(async ({ data, context }): Promise<Quote> => {
    const { supabase, userId } = context;
    // Server-side authorization check: user must have proposals.create permission (or explicit admin grant)
    await requireOrgMembership(supabase, userId, data.orgId, "proposals.create");
    const admin = getSupabaseAdmin();
    return saveOrgProposal(admin, data.orgId, data.quote as unknown as Quote, userId);
  });

export const deleteProposal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        orgId: z.string().uuid(),
        proposalId: z.string().min(1),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "proposals.create");
    const admin = getSupabaseAdmin();
    await deleteOrgProposal(admin, data.orgId, data.proposalId);
    return { success: true };
  });

export const setUserProposalAccess = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        orgId: z.string().uuid(),
        targetUserId: z.string().uuid(),
        allowed: z.boolean(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "team.manage_roles");

    const admin = getSupabaseAdmin();
    const config = await getOrgAccessConfig(admin, data.orgId);
    const updatedAccess = {
      ...(config.proposal_access || {}),
      [data.targetUserId]: data.allowed,
    };

    const nextConfig = {
      ...config,
      proposal_access: updatedAccess,
    };

    await saveOrgAccessConfig(admin, data.orgId, nextConfig);
    return { success: true };
  });

export const getLeadProposalContext = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        orgId: z.string().uuid(),
        leadId: z.string().uuid(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "proposals.view");

    const { data: lead, error } = await supabase
      .from("leads")
      .select("id, name, email, phone, address, estimated_value, service_type, notes")
      .eq("org_id", data.orgId)
      .eq("id", data.leadId)
      .maybeSingle();

    if (error || !lead) return null;
    return lead;
  });
