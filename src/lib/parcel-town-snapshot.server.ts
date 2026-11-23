import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import {
  TOWN_PARCEL_BUCKET,
  townParcelChunkPath,
  type TownParcelSnapshot,
} from "./parcel-town-snapshot";

export async function readTownParcelSnapshot(townId: number): Promise<TownParcelSnapshot | null> {
  const admin = getSupabaseAdmin();
  const { data, error } = await admin
    .from("town_parcel_snapshots")
    .select(
      "version,chunk_count,record_count,published_at,checked_at,fiscal_year_min,fiscal_year_max",
    )
    .eq("town_id", townId)
    .maybeSingle();
  if (error?.code === "42P01" || error?.code === "PGRST205") return null;
  if (error) throw new Error("Could not read the stored town map.");
  if (!data) return null;

  const paths = Array.from({ length: data.chunk_count }, (_, index) =>
    townParcelChunkPath(townId, data.version, index),
  );
  const { data: signed, error: signingError } = await admin.storage
    .from(TOWN_PARCEL_BUCKET)
    .createSignedUrls(paths, 6 * 60 * 60);
  if (signingError || !signed) throw new Error("Could not open the stored town map.");
  const urlsByPath = new Map(signed.map(({ path, signedUrl }) => [path, signedUrl]));
  const urls = paths.map((path) => urlsByPath.get(path));
  if (urls.some((url) => !url)) throw new Error("The stored town map is incomplete.");
  return {
    version: data.version,
    urls: urls as string[],
    recordCount: data.record_count,
    publishedAt: data.published_at,
    checkedAt: data.checked_at,
    fiscalYearMin: data.fiscal_year_min,
    fiscalYearMax: data.fiscal_year_max,
  };
}
