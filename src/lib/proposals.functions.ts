import { requireLeadRecord, permittedQuotes } from "./record-access.server";
import { canViewFinances } from "./financial-access.server";
import { customerSettings, customerCatalog, customerQuote } from "./financial-access";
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
  loadProposalLead,
} from "@/lib/proposals.server";
import { getOrgAccessConfig, saveOrgAccessConfig } from "@/lib/roles.server";
import type { Equipment, Quote, Settings } from "@/lib/proposals/types";
import { proposalStageError } from "./workflow";
import { getLeadWorkflow, getOrgWorkflowConfig } from "./workflow.server";

export const getProposalSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ orgId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }): Promise<Settings> => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "proposals.view");
    const admin = getSupabaseAdmin();
    const settings = await getOrgProposalSettings(admin, data.orgId);
    return (await canViewFinances(supabase, userId, data.orgId))
      ? settings
      : customerSettings(settings);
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
    const catalog = await getOrgProposalCatalog(admin, data.orgId);
    return (await canViewFinances(supabase, userId, data.orgId))
      ? catalog
      : customerCatalog(catalog, await getOrgProposalSettings(admin, data.orgId));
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
    const quotes = await permittedQuotes(
      supabase,
      userId,
      data.orgId,
      await getOrgProposals(admin, data.orgId),
    );
    if (await canViewFinances(supabase, userId, data.orgId)) return quotes;
    const settings = await getOrgProposalSettings(admin, data.orgId);
    return quotes.map((q) => customerQuote(q, settings));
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
    const quote = await getOrgProposalById(admin, data.orgId, data.proposalId);
    if (quote) await requireLeadRecord(supabase, userId, data.orgId, quote.leadId);
    return !quote || (await canViewFinances(supabase, userId, data.orgId))
      ? quote
      : customerQuote(quote, await getOrgProposalSettings(admin, data.orgId));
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
    const financial = await canViewFinances(supabase, userId, data.orgId);
    let quote = data.quote as unknown as Quote;
    await requireLeadRecord(supabase, userId, data.orgId, quote.leadId);
    const previous = quote.id ? await getOrgProposalById(admin, data.orgId, quote.id) : null;
    if (previous) await requireLeadRecord(supabase, userId, data.orgId, previous.leadId);
    if (!financial) {
      const catalog = await getOrgProposalCatalog(admin, data.orgId);
      const settings = await getOrgProposalSettings(admin, data.orgId);
      quote = {
        ...quote,
        tiers: quote.tiers.map((tier) => ({
          ...tier,
          items: tier.items.map((item) => {
            const equipment = catalog.equipment.find((e) => e.id === item.refId);
            const addon = catalog.addons.find((a) => a.id === item.refId);
            const cost =
              item.kind === "equipment" && equipment
                ? (catalog.costOverrides[equipment.id] ?? equipment.cost)
                : item.kind === "addon" && addon
                  ? addon.cost
                  : 0;
            return { ...item, unitCost: cost, fixedPrice: item.fixedPrice ?? item.unitCost };
          }),
        })),
      };
      const saved = await saveOrgProposal(admin, data.orgId, quote, userId);
      return customerQuote(saved, settings);
    }
    return saveOrgProposal(admin, data.orgId, quote, userId);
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
    const previous = await getOrgProposalById(admin, data.orgId, data.proposalId);
    if (previous) await requireLeadRecord(supabase, userId, data.orgId, previous.leadId);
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

    const admin = getSupabaseAdmin();
    await requireLeadRecord(supabase, userId, data.orgId, data.leadId);
    const [lead, workflow, config] = await Promise.all([
      loadProposalLead(admin, data.orgId, data.leadId),
      getLeadWorkflow(admin, data.orgId, data.leadId),
      getOrgWorkflowConfig(admin, data.orgId),
    ]);
    if (!lead) return null;
    return { ...lead, proposalError: proposalStageError(config, workflow) };
  });
