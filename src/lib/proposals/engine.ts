import { z } from "zod";

export const MANUAL_J_MAX_BYTES = 4 * 1024 * 1024;
const label = z.string().min(1).max(240);
const sha256 = z.string().regex(/^[a-f0-9]{64}$/);
const load = z.number().finite().nonnegative();
export const engineOptions = z.enum(["dual_fuel", "full_electric"]);

export const engineIntake = z.object({
  existing_fuel: z.enum(["oil", "gas", "propane", "electric"]),
  option_type: engineOptions,
  preferred_brand: z.enum(["Bosch", "Fujitsu"]).nullable(),
  ducted_zones: z
    .array(
      z.object({
        zone_name: label,
        stories: z.array(label).min(1).max(20),
        backup_mode: z.enum(["keep_existing_furnace", "new_gas_furnace", "electric_strip"]),
        furnace_cabinet_width_in: z.number().positive().max(100).nullable(),
      }),
    )
    .max(20),
  indoor_head_style: z.enum(["wall_mount", "cassette_4w", "cassette_1w", "ducted_idu"]),
  want_24v_thermostat: z.boolean(),
  addons: z.array(z.enum(["oil_tank_removal", "heat_pump_water_heater"])).max(2),
});
export const engineReport = z.object({
  reportSha256: sha256,
  address: z.string().max(500).nullable(),
  heatingBtuh: load.nullable(),
  coolingBtuh: load.nullable(),
  roomCount: z.number().int().nonnegative(),
  warnings: z.array(z.string()),
  ductedStories: z.array(label),
});
export const engineDraft = z.object({
  report: engineReport,
  catalogRevision: sha256,
  option: engineOptions,
  status: z.enum(["preliminary", "incomplete"]),
  equipment: z.array(
    z.object({ model: label, role: label, quantity: z.number().int().positive() }),
  ),
  assemblies: z.array(
    z.object({
      outdoorModel: label,
      distribution: z.enum(["ducted", "ductless"]),
      zones: z.array(
        z.object({
          name: label,
          heatingBtuh: load,
          coolingBtuh: load,
          rooms: z.array(z.object({ name: label, story: label })),
        }),
      ),
    }),
  ),
  review: z.array(z.string()),
  pricing: z.object({
    status: z.literal("pending"),
    targetGrossMargin: z.literal("0.45"),
    abodePosition: z.literal("0.35"),
    ceiling: z.literal("abode_high"),
  }),
});
export const engineGenerate = z.object({ inspected_sha256: sha256, intake: engineIntake });
export type EngineIntake = z.infer<typeof engineIntake>;
export type EngineReport = z.infer<typeof engineReport>;
export type EngineDraft = z.infer<typeof engineDraft>;
