import type { SupabaseClient } from "@supabase/supabase-js";
import type { publishPropertyCatalog } from "./refresh-property-catalogs.mjs";

export function readSourceRevision(fetchSource: typeof fetch): Promise<number>;
export function refreshTown(
  admin: SupabaseClient,
  townId: number,
  fetchSource: typeof fetch,
  sourceRevision: number,
  stagedSnapshot?: undefined,
  beforePublish?: typeof publishPropertyCatalog,
): Promise<string>;
