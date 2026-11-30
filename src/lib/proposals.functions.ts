import { crmUuid } from "@/lib/validation";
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
import type { Equipment, Quote, Settings } from "@/lib/proposals/types";
import { proposalStageError } from "./workflow";
import { getLeadWorkflow, getOrgWorkflowConfig } from "./workflow.server";

export const getProposalSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ orgId: crmUuid() }).parse(input))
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
  .validator((input: unknown) =>
    z
      .object({
        orgId: crmUuid(),
        settings: z.record(z.string(), z.unknown()),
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
  .validator((input: unknown) => z.object({ orgId: crmUuid() }).parse(input))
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
  .validator((input: unknown) =>
    z
      .object({
        orgId: crmUuid(),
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
  .validator((input: unknown) =>
    z
      .object({
        orgId: crmUuid(),
        itemId: z.string().min(1),
        patch: z.record(z.string(), z.unknown()),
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
  .validator((input: unknown) =>
    z
      .object({
        orgId: crmUuid(),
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
  .validator((input: unknown) => z.object({ orgId: crmUuid() }).parse(input))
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
  .validator((input: unknown) =>
    z
      .object({
        orgId: crmUuid(),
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
  .validator((input: unknown) =>
    z
      .object({
        orgId: crmUuid(),
        quote: z.record(z.string(), z.unknown()),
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
  .validator((input: unknown) =>
    z
      .object({
        orgId: crmUuid(),
        proposalId: z.string().min(1).max(180),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "proposals.create");
    const admin = getSupabaseAdmin();
    const previous = await getOrgProposalById(admin, data.orgId, data.proposalId);
    if (!previous || !(await permittedQuotes(supabase, userId, data.orgId, [previous])).length)
      throw new Error("This proposal is unavailable or outside your proposal access.");
    await deleteOrgProposal(admin, data.orgId, data.proposalId, previous);
    return { success: true };
  });

export const setUserProposalAccess = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        orgId: crmUuid(),
        targetUserId: crmUuid(),
        allowed: z.boolean(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId, "team.manage_roles");
    if (data.targetUserId === userId)
      throw new Error("You can’t change your own Proposal Tool access.");
    const { error } = await getSupabaseAdmin().rpc("set_workspace_member_proposal_access", {
      p_org: data.orgId,
      p_actor: userId,
      p_target: data.targetUserId,
      p_allowed: data.allowed,
    });
    if (error?.code === "PGRST202")
      throw new Error("Apply migration 0041 before changing Proposal Tool access.");
    if (error) throw new Error(error.message);
    return { success: true };
  });

export const getLeadProposalContext = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        orgId: crmUuid(),
        leadId: crmUuid(),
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
    const { proposalAutofill } = await import("./proposal-autofill.server");
    const autofill = await proposalAutofill(supabase, data.orgId, data.leadId, lead.notes);
    return { ...lead, autofill, proposalError: proposalStageError(config, workflow) };
  });
