import type { OrgCatalogData } from "./proposals.server";
import type { Quote, Settings, LineItem } from "./proposals/types";
import { lineRetail, retailFromCost } from "./proposals/pricing";
import type { SavedEvaluationVersion } from "./household-estimates";

export function customerSettings(settings: Settings): Settings {
  return {
    ...settings,
    marginPct: 0,
    costOverrides: {},
    addons: settings.addons.map((a) => ({
      ...a,
      cost: retailFromCost(a.cost, settings.marginPct),
    })),
  };
}
export function customerCatalog(catalog: OrgCatalogData, settings: Settings): OrgCatalogData {
  return {
    ...catalog,
    costOverrides: {},
    equipment: catalog.equipment.map((e) => ({
      ...e,
      cost: retailFromCost(catalog.costOverrides[e.id] ?? e.cost, settings.marginPct),
    })),
    addons: catalog.addons.map((a) => ({ ...a, cost: retailFromCost(a.cost, settings.marginPct) })),
  };
}
function customerLine(item: LineItem, marginPct: number): LineItem {
  return { ...item, unitCost: 0, fixedPrice: lineRetail(item, { marginPct } as Settings) };
}
export function customerQuote(quote: Quote, settings: Settings): Quote {
  return {
    ...quote,
    tiers: quote.tiers.map((tier) => ({
      ...tier,
      items: tier.items.map((item) => customerLine(item, settings.marginPct)),
    })),
  };
}
export function customerVersion<T extends SavedEvaluationVersion>(version: T): T {
  const payload = version.payload;
  const margin = payload.pricing.marginPct;
  if ("options" in payload)
    return {
      ...version,
      payload: {
        ...payload,
        pricing: { ...payload.pricing, marginPct: 0 },
        options: payload.options.map((option) => ({
          ...option,
          items: option.items.map((i) => customerLine(i, margin)),
        })),
      },
    };
  return {
    ...version,
    payload: {
      ...payload,
      pricing: {
        ...payload.pricing,
        marginPct: 0,
        items: payload.pricing.items.map((i) => customerLine(i, margin)),
      },
    },
  };
}
