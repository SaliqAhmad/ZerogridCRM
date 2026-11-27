import type { SupabaseClient } from "@supabase/supabase-js";

export function publishPropertyCatalog(
  bucket: ReturnType<SupabaseClient["storage"]["from"]>,
  town: { town_id: number; version: string; chunk_count: number; record_count: number },
  stagedChunks?: (Buffer | string)[],
): Promise<string>;
