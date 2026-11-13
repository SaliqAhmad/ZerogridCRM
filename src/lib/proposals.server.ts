import type { SupabaseClient } from "@supabase/supabase-js";
import { withLeadPlacement, leadPlacementFilter } from "./lead-placement";
import { proposalStageError, resolveWorkflowConfig, type OrgWorkflowConfig } from "./workflow";
import type { LeadWorkflowRecord } from "./workflow.server";
import { DEFAULT_ADDONS } from "./proposals/addons.server";
import { EQUIPMENT as RAW } from "./proposals/catalog-data.server";
const EQUIPMENT: Equipment[] = RAW.map((e) =>
  e.model.startsWith("BMS-") ? { ...e, category: "Bosch Accessories", btu: null } : e,
);
import type { Addon, Equipment, Quote, Settings, Tier } from "./proposals/types";

export const defaultProposalSettings = (): Settings => ({
  marginPct: 45,
  laborRate: 125,
  costOverrides: {},
  addons: DEFAULT_ADDONS,
  rebates: {
    wholeHome: 10000,
    partialPerTon: 1250,
    partialCap: 10000,
    basicPerTon: 500,
    fed25cCap: 2000,
    fed25cRate: 30,
  },
  heatLoanMax: 25000,
  heatLoanMonths: 84,
  company: {
    name: "ZeroGrid LLC",
    address: "59 Cambridge Rd",
    city: "Woburn, MA 01801",
    phone: "(781) 555-0199",
    email: "info@zerogrid.com",
    license: "CS-112233",
    logo: "",
  },
  rep: { name: "", phone: "", email: "" },
});

export async function getOrgProposalSettings(
  supabase: SupabaseClient,
  orgId: string,
  strict = false,
): Promise<Settings> {
  const { data: org, error } = await supabase
    .from("organizations")
    .select("theme")
    .eq("id", orgId)
    .maybeSingle();

  if (strict && (error || !org)) throw new Error("Could not load current organization pricing");

  if (error || !org) return defaultProposalSettings();

  const theme = (org["theme"] as Record<string, unknown> | null) ?? {};
  const saved = (theme["proposal_settings"] as Partial<Settings> | undefined) ?? {};
  const defaults = defaultProposalSettings();

  return {
    ...defaults,
    ...saved,
    rebates: { ...defaults.rebates, ...(saved.rebates ?? {}) },
    company: { ...defaults.company, ...(saved.company ?? {}) },
    rep: { ...defaults.rep, ...(saved.rep ?? {}) },
    addons: saved.addons?.length ? saved.addons : defaults.addons,
    costOverrides: saved.costOverrides ?? {},
  };
}

export async function saveOrgProposalSettings(
  admin: SupabaseClient,
  orgId: string,
  settings: Partial<Settings>,
): Promise<Settings> {
  const { data: org, error } = await admin
    .from("organizations")
    .select("theme")
    .eq("id", orgId)
    .single();

  if (error || !org) throw new Error("Organization not found");

  const currentTheme = (org["theme"] as Record<string, unknown> | null) ?? {};
  const defaults = defaultProposalSettings();
  const saved = (currentTheme["proposal_settings"] as Partial<Settings> | undefined) ?? {};

  const currentSettings: Settings = {
    ...defaults,
    ...saved,
    rebates: { ...defaults.rebates, ...(saved.rebates ?? {}) },
    company: { ...defaults.company, ...(saved.company ?? {}) },
    rep: { ...defaults.rep, ...(saved.rep ?? {}) },
    addons: saved.addons?.length ? saved.addons : defaults.addons,
    costOverrides: saved.costOverrides ?? {},
  };

  const updatedSettings: Settings = {
    ...currentSettings,
    ...settings,
    rebates: {
      ...currentSettings.rebates,
      ...(settings.rebates ?? {}),
    },
    company: {
      ...currentSettings.company,
      ...(settings.company ?? {}),
    },
    rep: {
      ...currentSettings.rep,
      ...(settings.rep ?? {}),
    },
    addons: settings.addons ?? currentSettings.addons,
    costOverrides: settings.costOverrides ?? currentSettings.costOverrides,
  };

  const nextTheme = {
    ...currentTheme,
    proposal_settings: updatedSettings,
  };

  const { error: updateError } = await admin
    .from("organizations")
    .update({ theme: nextTheme })
    .eq("id", orgId);

  if (updateError) {
    throw new Error(`Failed to save proposal settings: ${updateError.message}`);
  }

  return updatedSettings;
}

export type OrgCatalogData = {
  equipment: Equipment[];
  costOverrides: Record<string, number>;
  addons: Addon[];
};

export async function getOrgProposalCatalog(
  supabase: SupabaseClient,
  orgId: string,
  strict = false,
): Promise<OrgCatalogData> {
  const { data: org, error } = await supabase
    .from("organizations")
    .select("theme")
    .eq("id", orgId)
    .maybeSingle();

  if (strict && (error || !org)) throw new Error("Could not load current organization pricing");

  const theme = (org?.["theme"] as Record<string, unknown> | null) ?? {};
  const defaults = defaultProposalSettings();
  const savedSettings = (theme["proposal_settings"] as Partial<Settings> | undefined) ?? {};
  const costOverrides = savedSettings.costOverrides ?? defaults.costOverrides;
  const addons = savedSettings.addons?.length ? savedSettings.addons : defaults.addons;

  const customEquipment = (theme["custom_equipment"] as Equipment[] | undefined) ?? [];
  const deletedEquipmentIds = new Set(
    (theme["deleted_equipment_ids"] as string[] | undefined) ?? [],
  );

  // Merge built-in equipment (excluding deleted) with custom equipment
  const activeBase = EQUIPMENT.filter((e) => !deletedEquipmentIds.has(e.id));
  const combined = [...activeBase, ...customEquipment];

  return {
    equipment: combined,
    costOverrides,
    addons,
  };
}

export async function addCustomEquipment(
  admin: SupabaseClient,
  orgId: string,
  item: Omit<Equipment, "id"> & { id?: string },
): Promise<Equipment> {
  const { data: org, error } = await admin
    .from("organizations")
    .select("theme")
    .eq("id", orgId)
    .single();

  if (error || !org) throw new Error("Organization not found");

  const theme = (org["theme"] as Record<string, unknown> | null) ?? {};
  const customEquipment = (theme["custom_equipment"] as Equipment[] | undefined) ?? [];

  const newItem: Equipment = {
    id: item.id || `custom_eq_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    brand: item.brand,
    category: item.category,
    model: item.model,
    description: item.description,
    btu: item.btu,
    list: Number(item.list) || 0,
    cost: Number(item.cost) || 0,
    isCustom: true,
  };

  const nextTheme = {
    ...theme,
    custom_equipment: [...customEquipment, newItem],
  };

  await admin.from("organizations").update({ theme: nextTheme }).eq("id", orgId);
  return newItem;
}

export async function updateCatalogItem(
  admin: SupabaseClient,
  orgId: string,
  itemId: string,
  patch: Partial<Equipment>,
): Promise<void> {
  const { data: org, error } = await admin
    .from("organizations")
    .select("theme")
    .eq("id", orgId)
    .single();

  if (error || !org) throw new Error("Organization not found");

  const theme = (org["theme"] as Record<string, unknown> | null) ?? {};
  const customEquipment = (theme["custom_equipment"] as Equipment[] | undefined) ?? [];
  const customIdx = customEquipment.findIndex((e) => e.id === itemId);

  const existing = customEquipment[customIdx];
  if (existing) {
    // Update custom equipment item
    const updated = [...customEquipment];
    updated[customIdx] = { ...existing, ...patch };
    await admin
      .from("organizations")
      .update({ theme: { ...theme, custom_equipment: updated } })
      .eq("id", orgId);
  } else if (patch.cost !== undefined) {
    // For standard built-in equipment, update cost via costOverrides directly in theme
    const savedSettings = (theme["proposal_settings"] as Record<string, unknown> | undefined) ?? {};
    const currentOverrides =
      (savedSettings["costOverrides"] as Record<string, number> | undefined) ?? {};
    const nextOverrides = { ...currentOverrides, [itemId]: patch.cost };
    const nextTheme = {
      ...theme,
      proposal_settings: {
        ...savedSettings,
        costOverrides: nextOverrides,
      },
    };
    await admin.from("organizations").update({ theme: nextTheme }).eq("id", orgId);
  }
}

export async function deleteCatalogItem(
  admin: SupabaseClient,
  orgId: string,
  itemId: string,
): Promise<void> {
  const { data: org, error } = await admin
    .from("organizations")
    .select("theme")
    .eq("id", orgId)
    .single();

  if (error || !org) throw new Error("Organization not found");

  const theme = (org["theme"] as Record<string, unknown> | null) ?? {};
  const customEquipment = (theme["custom_equipment"] as Equipment[] | undefined) ?? [];
  const customIdx = customEquipment.findIndex((e) => e.id === itemId);

  if (customIdx !== -1) {
    const updated = customEquipment.filter((e) => e.id !== itemId);
    await admin
      .from("organizations")
      .update({ theme: { ...theme, custom_equipment: updated } })
      .eq("id", orgId);
  } else {
    // Base catalog item: mark as deleted
    const deleted = new Set((theme["deleted_equipment_ids"] as string[] | undefined) ?? []);
    deleted.add(itemId);
    await admin
      .from("organizations")
      .update({
        theme: { ...theme, deleted_equipment_ids: Array.from(deleted) },
      })
      .eq("id", orgId);
  }
}

export async function getOrgProposals(supabase: SupabaseClient, orgId: string): Promise<Quote[]> {
  const { data: org, error } = await supabase
    .from("organizations")
    .select("theme")
    .eq("id", orgId)
    .maybeSingle();

  if (error || !org) return [];

  const theme = (org["theme"] as Record<string, unknown> | null) ?? {};
  const proposalsMap = (theme["proposals"] as Record<string, Quote> | undefined) ?? {};

  return Object.values(proposalsMap).sort((a, b) => {
    const da = a.updatedAt || a.date;
    const db = b.updatedAt || b.date;
    return db.localeCompare(da);
  });
}

export async function getOrgProposalById(
  supabase: SupabaseClient,
  orgId: string,
  proposalId: string,
): Promise<Quote | null> {
  const { data: org, error } = await supabase
    .from("organizations")
    .select("theme")
    .eq("id", orgId)
    .maybeSingle();

  if (error || !org) return null;

  const theme = (org["theme"] as Record<string, unknown> | null) ?? {};
  const proposalsMap = (theme["proposals"] as Record<string, Quote> | undefined) ?? {};
  return proposalsMap[proposalId] ?? null;
}

export async function loadProposalLead(admin: SupabaseClient, orgId: string, leadId: string) {
  const result = await withLeadPlacement((legacy) =>
    admin
      .from("leads")
      .select("id,name,email,phone,address,estimated_value,service_type,notes")
      .eq("org_id", orgId)
      .eq("id", leadId)
      .is("deleted_at", null)
      .or(leadPlacementFilter("pipeline", "all", legacy))
      .maybeSingle(),
  );
  if (result.error) throw new Error("Could not verify this lead.");
  return result.data;
}

export async function saveOrgProposal(
  admin: SupabaseClient,
  orgId: string,
  quote: Quote,
  userId?: string,
): Promise<Quote> {
  const { data: org, error } = await admin
    .from("organizations")
    .select("theme")
    .eq("id", orgId)
    .single();

  if (error || !org) throw new Error("Organization not found");

  const now = new Date().toISOString();
  const proposalId = quote.id || `prop_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const proposalNumber =
    quote.number || `ZG-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;

  const savedQuote: Quote = {
    ...quote,
    id: proposalId,
    number: proposalNumber,
    status: quote.status || "draft",
    createdAt: quote.createdAt || now,
    updatedAt: now,
  };

  const theme = (org["theme"] as Record<string, unknown> | null) ?? {};
  const proposalsMap = (theme["proposals"] as Record<string, Quote> | undefined) ?? {};
  const existing = Object.hasOwn(proposalsMap, proposalId) ? proposalsMap[proposalId] : undefined;
  if (existing) {
    if ((existing.leadId ?? null) !== (quote.leadId ?? null))
      throw new Error("An existing proposal cannot be moved to a different lead.");
    savedQuote.createdAt = existing.createdAt ?? now;
  } else {
    if (!quote.leadId)
      throw new Error("Create proposals from a lead at its configured proposal creation stage.");
    const lead = await loadProposalLead(admin, orgId, quote.leadId);
    if (!lead) throw new Error("Convert this pre-lead to Leads before creating a proposal.");
    const workflows = (theme["lead_workflows"] ?? {}) as Record<string, LeadWorkflowRecord>;
    const message = proposalStageError(
      resolveWorkflowConfig(theme["workflow_config"] as Partial<OrgWorkflowConfig> | undefined),
      workflows[quote.leadId],
    );
    if (message) throw new Error(message);
  }

  const workflows = (theme["lead_workflows"] ?? {}) as Record<string, LeadWorkflowRecord>;
  const saved = await admin.rpc("save_workspace_proposal", {
    p_org: orgId,
    p_id: proposalId,
    p_expected: existing ?? null,
    p_next: savedQuote,
    p_lead: existing ? null : (savedQuote.leadId ?? null),
    p_expected_workflow: existing ? null : (workflows[savedQuote.leadId!] ?? null),
    p_expected_config: theme["workflow_config"] ?? null,
  });
  if (saved.error?.code === "PGRST202")
    throw new Error("Apply migration 0025 before saving proposals.");
  if (saved.error || !saved.data)
    throw new Error("The workspace or workflow changed. Refresh before saving this proposal.");

  // If linked to a lead, log activity
  if (savedQuote.leadId) {
    try {
      const selected =
        savedQuote.tiers.find((t) => t.id === savedQuote.selectedTierId) ?? savedQuote.tiers[0];
      const tierName = selected?.name || "Quote";
      await admin.from("lead_activities").insert({
        lead_id: savedQuote.leadId,
        org_id: orgId,
        actor_id: userId ?? null,
        event_type: "proposal_generated",
        description: `${existing ? "Updated" : "Created"} proposal ${proposalNumber}`,
        metadata: {
          proposal_id: proposalId,
          proposal_number: proposalNumber,
          customer_name: savedQuote.customer.name,
          tier_name: tierName,
        },
      });
    } catch (e) {
      console.warn("Could not log proposal activity to lead:", e);
    }
  }

  return savedQuote;
}

export async function deleteOrgProposal(
  admin: SupabaseClient,
  orgId: string,
  proposalId: string,
): Promise<void> {
  const { data: org, error } = await admin
    .from("organizations")
    .select("theme")
    .eq("id", orgId)
    .single();

  if (error || !org) throw new Error("Organization not found");

  const theme = (org["theme"] as Record<string, unknown> | null) ?? {};
  const proposalsMap = (theme["proposals"] as Record<string, Quote> | undefined) ?? {};
  if (!Object.hasOwn(proposalsMap, proposalId)) return;
  const saved = await admin.rpc("save_workspace_proposal", {
    p_org: orgId,
    p_id: proposalId,
    p_expected: proposalsMap[proposalId],
    p_next: null,
    p_lead: null,
    p_expected_workflow: null,
    p_expected_config: null,
  });
  if (saved.error?.code === "PGRST202")
    throw new Error("Apply migration 0025 before deleting proposals.");
  if (saved.error || !saved.data)
    throw new Error("This proposal changed. Refresh before deleting it.");
}
