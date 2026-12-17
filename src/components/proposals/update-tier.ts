import { setQuote } from "@/lib/proposals/store";
import type { Tier } from "@/lib/proposals/types";

export const updateTier = (id: string, fn: (t: Tier) => Tier) =>
  setQuote((q) => ({ ...q, tiers: q.tiers.map((t) => (t.id === id ? fn(t) : t)) }));
