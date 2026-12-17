import { businessDay } from "@/lib/crm-time";
import { customerQuote, customerSettings } from "../financial-access";
import { useSyncExternalStore } from "react";
import { DEFAULT_ADDONS, addonLine, enableRandomIds, equipmentLine, findEq, uid } from "./catalog";
import type { Quote, Settings, Tier } from "./types";

export const defaultSettings = (): Settings => ({
  marginPct: 0,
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

const a = (id: string) => DEFAULT_ADDONS.find((x) => x.id === id) || DEFAULT_ADDONS[0];

export function seedTiers(): Tier[] {
  const e = (id: string, q = 1) => equipmentLine(findEq(id), {}, q);
  return [
    {
      id: uid(),
      name: "Good",
      tagline: "Fujitsu ductless — 2 zones",
      items: [
        e("AOUH24KWAH3"),
        e("ASUH12KPAS", 2),
        addonLine(a("stand")),
        addonLine(a("lineset"), 25),
        addonLine(a("disc")),
      ],
      massSave: "partial",
      fed25c: true,
    },
    {
      id: uid(),
      name: "Better",
      tagline: "Bosch BMS500 Max Performance cold climate",
      items: [
        e("BMS500-AAM027-1CSXHD"),
        e("BMS500-AAU012-1AHWXD", 2),
        addonLine(a("stand")),
        addonLine(a("baffle")),
        addonLine(a("lineset"), 25),
        addonLine(a("disc")),
      ],
      massSave: "partial",
      fed25c: true,
    },
    {
      id: uid(),
      name: "Best",
      tagline: "Bosch inverter heat pump + 97% gas furnace dual-fuel",
      items: [
        e("BOHA-36MTB-M18S"),
        e("BMAC3036BBTA"),
        e("BGH97M080B3A"),
        addonLine(a("tstat")),
        addonLine(a("cpump")),
        addonLine(a("disc")),
      ],
      massSave: "basic",
      fed25c: true,
    },
  ];
}

export const newNumber = () =>
  `ZG-${businessDay().slice(0, 4)}-${Math.floor(1000 + Math.random() * 9000)}`;

export const defaultQuote = (number = "ZG-DRAFT"): Quote => ({
  number,
  date: businessDay(),
  customer: { name: "", address: "", city: "", phone: "", email: "" },
  mode: "gbb",
  tiers: seedTiers(),
  selectedTierId: null,
  financing: "heat",
  depositPct: 30,
  apr: 4.99,
  termMonths: 120,
  notes: "",
  scope:
    "Furnish and install the equipment listed below per manufacturer specifications and Massachusetts code. Includes refrigerant line sets, condensate management, electrical connection from existing disconnect, pressure test, triple evacuation, system start-up, commissioning, and homeowner walkthrough. Removal and disposal of packaging and job debris. Permits included.",
});

type State = { settings: Settings; quote: Quote };
const KEY = "zerogrid-quote-crm-v2";
const initialState: State = { settings: defaultSettings(), quote: defaultQuote() };
let state: State = initialState;
let hydrated = false;
let storageError = "";
const statusListeners = new Set<() => void>();
const statusNotify = () => statusListeners.forEach((l) => l());

export const useStorageStatus = () => {
  const ready = useSyncExternalStore(
    (l) => {
      statusListeners.add(l);
      return () => {
        statusListeners.delete(l);
      };
    },
    () => hydrated,
    () => false,
  );
  const error = useSyncExternalStore(
    (l) => {
      statusListeners.add(l);
      return () => {
        statusListeners.delete(l);
      };
    },
    () => storageError,
    () => "",
  );
  return { ready, error };
};

const listeners = new Set<() => void>();

function emit() {
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(
        KEY,
        JSON.stringify({
          settings: customerSettings(state.settings),
          quote: customerQuote(state.quote, state.settings),
        }),
      );
      storageError = "";
    } catch {
      storageError =
        "Changes are available in this tab but couldn’t be saved locally on this device.";
    }
    statusNotify();
  }
  listeners.forEach((l) => l());
}

export function hydrate(serverSettings?: Settings, initialQuote?: Quote | null) {
  if (typeof window === "undefined") return;
  enableRandomIds();
  localStorage.removeItem("zerogrid-quote-crm-v1");

  if (serverSettings) {
    state = { ...state, settings: { ...defaultSettings(), ...serverSettings } };
  }

  if (initialQuote) {
    state = { ...state, quote: { ...defaultQuote(), ...initialQuote } };
    hydrated = true;
    emit();
    return;
  }

  if (hydrated) {
    if (serverSettings) emit();
    return;
  }
  hydrated = true;

  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<State>;
      state = {
        settings: { ...defaultSettings(), ...(p.settings || {}), ...(serverSettings || {}) },
        quote: { ...defaultQuote(), ...(p.quote || {}) },
      };
    } else {
      state = { ...state, quote: defaultQuote(newNumber()) };
    }
  } catch {
    storageError = "Draft couldn't be restored from local storage.";
  }
  statusNotify();
  emit();
}

export const loadQuoteIntoStore = (quote: Quote, settings?: Settings) => {
  state = {
    settings: settings ? { ...defaultSettings(), ...settings } : state.settings,
    quote: { ...defaultQuote(), ...quote },
  };
  emit();
};

export const retrySave = () => emit();

export const setSettings = (fn: (s: Settings) => Settings) => {
  state = { ...state, settings: fn(state.settings) };
  emit();
};

export const setQuote = (fn: (q: Quote) => Quote) => {
  state = { ...state, quote: fn(state.quote) };
  emit();
};

export const resetQuote = (newDraftNumber?: string) => {
  state = { ...state, quote: defaultQuote(newDraftNumber || newNumber()) };
  emit();
};

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const useStore = () =>
  useSyncExternalStore(
    subscribe,
    () => state,
    () => initialState,
  );
