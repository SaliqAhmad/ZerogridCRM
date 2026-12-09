import { expect, it } from "vitest";
import {
  ALL_PERMISSIONS,
  DEFAULT_ROLES,
  hasPermission,
  resolveOrgRoles,
  rolePermissions,
} from "./permissions";
import {
  customerSettings,
  customerCatalog,
  customerQuote,
  customerVersion,
} from "./financial-access";
import { defaultProposalSettings } from "./proposals.server";
import { tierTotals } from "./proposals/pricing";
import type { Quote } from "./proposals/types";
import type { SavedEvaluationVersion } from "./household-estimates";
import { resolveOrgTheme } from "./theme";

it("reserves wholesale/catalog and organization finance access for Super Admin", () => {
  for (const role of DEFAULT_ROLES) {
    expect(hasPermission(role, "finances.view")).toBe(role.id === "super_admin");
    expect(hasPermission(role, "proposals.manage_catalog")).toBe(role.id === "super_admin");
  }
  const forged = resolveOrgRoles([
    { ...DEFAULT_ROLES[0], id: "custom_admin", permissions: ALL_PERMISSIONS },
  ]);
  expect(forged[0]?.permissions).not.toContain("finances.view");
  expect(forged[0]?.permissions).not.toContain("proposals.manage_catalog");
  expect(hasPermission(DEFAULT_ROLES[0], "proposals.create")).toBe(true);
});

it("removes Team and API Key permissions from Sales, including previously saved grants", () => {
  const sales = DEFAULT_ROLES.find((role) => role.id === "sales")!;
  const legacySales = { ...sales, permissions: [...ALL_PERMISSIONS] };
  const resolved = resolveOrgRoles([legacySales]).find((role) => role.id === "sales")!;
  for (const permission of [
    "team.view",
    "team.invite",
    "team.manage_roles",
    "api_keys.manage",
  ] as const) {
    expect(rolePermissions(sales)).not.toContain(permission);
    expect(rolePermissions(legacySales)).not.toContain(permission);
    expect(resolved.permissions).not.toContain(permission);
    expect(hasPermission(legacySales, permission, true)).toBe(false);
  }
  expect(hasPermission(sales, "leads.edit")).toBe(true);
  expect(hasPermission(sales, "inbox.view")).toBe(true);
  expect(
    hasPermission(
      DEFAULT_ROLES.find((role) => role.id === "admin"),
      "team.view",
    ),
  ).toBe(true);
  expect(DEFAULT_ROLES.some((role) => role.id === "manager" || role.id === "viewer")).toBe(false);
  expect(
    hasPermission(
      DEFAULT_ROLES.find((role) => role.id === "admin"),
      "api_keys.manage",
    ),
  ).toBe(false);
});

it("preserves customer proposal prices while excluding wholesale costs and actual margins", () => {
  const settings = { ...defaultProposalSettings(), marginPct: 40 };
  const quote = {
    tiers: [
      {
        id: "tier",
        name: "System",
        tagline: "",
        massSave: "none",
        fed25c: false,
        items: [
          {
            uid: "item",
            kind: "equipment",
            qty: 2,
            name: "Heat pump",
            unitCost: 1200,
            laborHours: 4,
          },
          {
            uid: "fixed",
            kind: "custom",
            qty: 1,
            name: "Permit",
            unitCost: 99,
            fixedPrice: 400,
            laborHours: 0,
          },
        ],
      },
    ],
  } as Quote;
  const safe = customerQuote(quote, settings);
  const safeSettings = customerSettings(settings);
  expect(safeSettings.marginPct).toBe(0);
  expect(safeSettings.costOverrides).toEqual({});
  expect(safe.tiers[0]!.items.every((i) => i.unitCost === 0)).toBe(true);
  expect(tierTotals(safe.tiers[0]!, safeSettings).subtotal).toBe(
    tierTotals(quote.tiers[0]!, settings).subtotal,
  );
  expect(quote.tiers[0]!.items[0]!.unitCost).toBe(1200);
});

it("uses current organization overrides when publishing customer catalog prices", () => {
  const safe = customerCatalog(
    {
      equipment: [
        {
          id: "model",
          brand: "A",
          model: "B",
          category: "C",
          description: "",
          btu: 12000,
          cost: 100,
          list: 400,
        },
      ],
      costOverrides: { model: 120 },
      addons: [{ id: "add", name: "Addon", unit: "ea", cost: 60, laborHours: 1 }],
    },
    { ...defaultProposalSettings(), marginPct: 40 },
  );
  expect(safe.costOverrides).toEqual({});
  expect(safe.equipment[0]?.cost).toBe(200);
  expect(safe.addons[0]?.cost).toBe(100);
});

it("removes private prices from every automatic option without changing saved cost and savings ranges", () => {
  const version = {
    payload: {
      method: "automatic-heating-screen-v1",
      pricing: { marginPct: 40, laborRate: 125 },
      options: [
        {
          id: "heat",
          items: [{ unitCost: 1200, qty: 1 }],
          installedCost: { low: 3000, typical: 4000, high: 5000 },
          annualSavings: { low: 100, typical: 200, high: 300 },
        },
      ],
    },
  } as unknown as SavedEvaluationVersion;
  const safe = customerVersion(version);
  expect(safe.payload.pricing.marginPct).toBe(0);
  if (!("options" in safe.payload)) throw new Error("Expected automatic payload");
  expect(safe.payload.options[0]!.items[0]).toMatchObject({ unitCost: 0, fixedPrice: 2000 });
  expect(safe.payload.options[0]!.installedCost).toEqual({ low: 3000, typical: 4000, high: 5000 });
  expect(version.payload.pricing.marginPct).toBe(40);
});

it("does not leak organization settings through the workspace branding DTO", () => {
  const theme = resolveOrgTheme({
    primary: "#123456",
    proposal_settings: { marginPct: 41 },
    proposals: { secret: true },
  } as never);
  expect(theme.primary).toBe("#123456");
  expect(theme).not.toHaveProperty("proposal_settings");
  expect(theme).not.toHaveProperty("proposals");
});
