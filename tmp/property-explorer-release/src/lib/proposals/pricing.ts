import type { LineItem, Quote, Settings, Tier } from "./types";

export const retailFromCost = (cost: number, marginPct: number) => {
  const m = Math.min(Math.max(marginPct, 0), 95) / 100;
  return Math.round((cost / (1 - m)) * 100) / 100;
};

export const lineRetail = (li: LineItem, s: Settings) =>
  li.fixedPrice != null ? li.fixedPrice : retailFromCost(li.unitCost, s.marginPct);

export const tierTons = (t: Tier) =>
  Math.round(
    (t.items.filter((i) => i.outdoor && i.btu).reduce((a, i) => a + (i.btu ?? 0) * i.qty, 0) /
      12000) *
      100,
  ) / 100;

export const massSaveRebate = (t: Tier, s: Settings) => {
  const tons = tierTons(t);
  switch (t.massSave) {
    case "whole":
      return s.rebates.wholeHome;
    case "partial":
      return Math.min(tons * s.rebates.partialPerTon, s.rebates.partialCap);
    case "basic":
      return tons * s.rebates.basicPerTon;
    default:
      return 0;
  }
};

export const fed25cCredit = (subtotal: number, enabled: boolean, s: Settings) =>
  enabled ? Math.min(Math.round(subtotal * s.rebates.fed25cRate) / 100, s.rebates.fed25cCap) : 0;

export function tierTotals(t: Tier, s: Settings) {
  let equipment = 0,
    cost = 0,
    hours = 0;
  for (const li of t.items) {
    equipment += lineRetail(li, s) * li.qty;
    cost += li.unitCost * li.qty;
    hours += li.laborHours * li.qty;
  }
  const labor = hours * s.laborRate;
  const subtotal = Math.round((equipment + labor) * 100) / 100;
  const massSave = massSaveRebate(t, s);
  const fed = fed25cCredit(subtotal, t.fed25c, s);
  const gross = subtotal - cost;
  return {
    equipment,
    labor,
    hours,
    cost,
    subtotal,
    massSave,
    fed,
    incentives: massSave + fed,
    net: Math.max(subtotal - massSave - fed, 0),
    grossMarginPct: subtotal ? (gross / subtotal) * 100 : 0,
    tons: tierTons(t),
  };
}

export const monthlyPayment = (principal: number, aprPct: number, months: number) => {
  if (principal <= 0 || months <= 0) return 0;
  const r = aprPct / 100 / 12;
  if (r === 0) return principal / months;
  return (principal * r) / (1 - Math.pow(1 + r, -months));
};

export function financing(q: Quote, subtotal: number, s: Settings) {
  const deposit = Math.round(subtotal * q.depositPct) / 100;
  const balance = subtotal - deposit;
  if (q.financing === "heat") {
    const financed = Math.min(balance, s.heatLoanMax);
    return {
      deposit,
      balance,
      financed,
      months: s.heatLoanMonths,
      apr: 0,
      monthly: monthlyPayment(financed, 0, s.heatLoanMonths),
      dueAtCompletion: balance - financed,
    };
  }
  if (q.financing === "loan") {
    return {
      deposit,
      balance,
      financed: balance,
      months: q.termMonths,
      apr: q.apr,
      monthly: monthlyPayment(balance, q.apr, q.termMonths),
      dueAtCompletion: 0,
    };
  }
  return {
    deposit,
    balance,
    financed: 0,
    months: 0,
    apr: 0,
    monthly: 0,
    dueAtCompletion: balance,
  };
}

export const usd = (n: number, cents = false) =>
  n.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: cents ? 2 : 0,
    minimumFractionDigits: cents ? 2 : 0,
  });
