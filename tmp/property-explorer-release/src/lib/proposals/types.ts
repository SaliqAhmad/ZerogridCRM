export type Equipment = {
  id: string;
  brand: string;
  category: string;
  model: string;
  description: string;
  btu: number | null;
  list: number;
  cost: number;
  isCustom?: boolean;
};

export type Addon = {
  id: string;
  name: string;
  unit: string;
  cost: number;
  laborHours: number;
};

export type LineItem = {
  uid: string;
  kind: "equipment" | "addon" | "custom";
  refId?: string;
  name: string;
  detail?: string;
  qty: number;
  unitCost: number;
  laborHours: number;
  btu?: number | null;
  outdoor?: boolean;
  /** custom items: fixed retail price instead of margin-derived */
  fixedPrice?: number;
};

export type MassSaveTier = "none" | "basic" | "partial" | "whole";

export type Tier = {
  id: string;
  name: string;
  tagline: string;
  items: LineItem[];
  massSave: MassSaveTier;
  fed25c: boolean;
};

export type FinancingType = "cash" | "heat" | "loan";

export type Settings = {
  marginPct: number;
  laborRate: number;
  costOverrides: Record<string, number>;
  addons: Addon[];
  rebates: {
    wholeHome: number;
    partialPerTon: number;
    partialCap: number;
    basicPerTon: number;
    fed25cCap: number;
    fed25cRate: number;
  };
  heatLoanMax: number;
  heatLoanMonths: number;
  company: {
    name: string;
    address: string;
    city: string;
    phone: string;
    email: string;
    license: string;
    logo: string;
  };
  rep: { name: string; phone: string; email: string };
};

export type Quote = {
  id?: string;
  leadId?: string;
  number: string;
  date: string;
  status?: "draft" | "sent" | "accepted" | "declined";
  utilityProvider?: string;
  startDate?: string;
  completionDate?: string;
  wizardStep?: number;
  customer: { name: string; address: string; city: string; phone: string; email: string };
  mode: "single" | "gbb";
  tiers: Tier[];
  selectedTierId: string | null;
  financing: FinancingType;
  depositPct: number;
  apr: number;
  termMonths: number;
  notes: string;
  scope: string;
  createdAt?: string;
  updatedAt?: string;
};
