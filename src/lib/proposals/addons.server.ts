import type { Addon } from "./types";
export const DEFAULT_ADDONS: [Addon, ...Addon[]] = [
  { id: "cpump", name: "Condensate pump", unit: "ea", cost: 85, laborHours: 1 },
  { id: "stand", name: "Outdoor stainless stand", unit: "ea", cost: 140, laborHours: 0.5 },
  { id: "lineset", name: "Extra line set", unit: "ft", cost: 4.5, laborHours: 0.05 },
  { id: "sleeve", name: "Wall core drill & sleeve", unit: "ea", cost: 25, laborHours: 0.5 },
  { id: "baffle", name: "Low-temp wind baffle", unit: "ea", cost: 180, laborHours: 0.5 },
  { id: "tstat", name: "Smart thermostat", unit: "ea", cost: 190, laborHours: 1 },
  { id: "disc", name: "Electrical disconnect & whip", unit: "ea", cost: 55, laborHours: 1 },
  { id: "linehide", name: "Line hide cover kit", unit: "ea", cost: 65, laborHours: 0.75 },
];
