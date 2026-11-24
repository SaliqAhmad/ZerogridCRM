import { gunzipSync, gzipSync } from "node:zlib";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { parseCsv } from "./lead-import";
import type { FuelObservation, ParcelFuel } from "./parcel-fuel";
import { TOWN_PARCEL_BUCKET } from "./parcel-town-snapshot";
import { saveCardSupplement } from "./property-card-supplements";

const Cambridge = 49;
const Boston = 35;
const cambridgeUrl = "https://data.cambridgema.gov";
const cambridgeDataset = "eey2-rv59";
const bostonCatalog = "https://data.boston.gov/api/3/action/package_show?id=property-assessment";
const path = (townId: number) => `heating-fuel/v1/${townId}.json.gz`;
const storage = () => getSupabaseAdmin().storage.from(TOWN_PARCEL_BUCKET);

type KnownFuel = Exclude<ParcelFuel, "unknown">;
type FuelSnapshot = {
  version: string;
  fiscalYear: number;
  sourceUrl: string;
  publishedAt: string;
  rows: [string, KnownFuel][];
  heatingSystems?: number;
};
type Assessment = { id: string; fuel: KnownFuel | undefined };
type CatalogRow = [number, string | null, string, string, string, string, number];

async function download<T>(file: string): Promise<T | null> {
  const { data, error } = await storage().download(file);
  if (error) {
    if (
      /not.found/i.test(error.message) ||
      ("statusCode" in error && String(error.statusCode) === "404")
    )
      return null;
    throw new Error("Could not read the Supabase parcel files.");
  }
  return JSON.parse(gunzipSync(Buffer.from(await data.arrayBuffer())).toString("utf8")) as T;
}

const cache = new Map<number, { until: number; pending: Promise<FuelObservation[]> }>();

export function readBulkParcelFuels(townId: number): Promise<FuelObservation[]> {
  if (townId !== Cambridge && townId !== Boston) return Promise.resolve([]);
  const existing = cache.get(townId);
  if (existing && existing.until > Date.now()) return existing.pending;
  const pending = download<FuelSnapshot>(path(townId)).then((data) =>
    (data?.rows ?? []).map(([parcel_key, fuel]) => ({
      parcel_key,
      fuel,
      source_url: data!.sourceUrl,
      checked_at: data!.publishedAt,
    })),
  );
  cache.set(townId, { until: Date.now() + 60_000, pending });
  void pending.catch(() => {
    if (cache.get(townId)?.pending === pending) cache.delete(townId);
  });
  return pending;
}

const cambridgeFuels = new Map<string, KnownFuel>([
  ["Gas", "gas"],
  ["Oil", "oil"],
  ["Electric", "electricity"],
  ["Propane", "propane"],
  ["Combination", "mixed"],
  ["Other", "other"],
  ["Wood", "other"],
]);

const normalizeId = (id: string) => id.trim().toUpperCase().replace(/_$/, "");

export function matchBulkParcelFuels(source: Assessment[], catalog: CatalogRow[]) {
  return matchBulkAssessmentValues(
    source.map(({ id, fuel }) => ({ id, value: fuel })),
    catalog,
  );
}

function matchBulkAssessmentValues<Value extends string>(
  source: { id: string; value: Value | undefined }[],
  catalog: CatalogRow[],
) {
  const byId = new Map<string, string | null>();
  for (const [, key, , , , category] of catalog) {
    if (!key) continue;
    const id = normalizeId((JSON.parse(key) as [number, string, string])[2]);
    if (id) byId.set(id, byId.has(id) || category !== "residential" ? null : key);
  }
  const occurrences = new Map<string, number>();
  for (const { id } of source) occurrences.set(id, (occurrences.get(id) ?? 0) + 1);
  const rows: [string, Value][] = [];
  let known = 0;
  for (const { id, value } of source) {
    if (!value) continue;
    known++;
    const key = byId.get(id);
    if (key && occurrences.get(id) === 1) rows.push([key, value]);
  }
  return { known, rows };
}

async function officialFetch(url: string, timeout = 18_000) {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeout), cache: "no-store" });
  if (!response.ok) throw new Error(`Assessment source returned HTTP ${response.status}.`);
  return response;
}

async function activeCatalog(townId: number) {
  const { data, error } = await getSupabaseAdmin()
    .from("town_parcel_snapshots")
    .select("version")
    .eq("town_id", townId)
    .single();
  if (error || !data) throw new Error("Could not read the active town snapshot.");
  return data.version as string;
}

async function readCatalog(townId: number, version: string) {
  const rows = await download<CatalogRow[]>(`catalog/v1/${townId}/${version}.json.gz`);
  if (!rows?.length)
    throw new Error("Build the active town property catalog before importing fuel.");
  return rows;
}

export async function refreshCambridgeFuel({ apply }: { apply: boolean }) {
  const [version, prior, metaResponse] = await Promise.all([
    activeCatalog(Cambridge),
    download<FuelSnapshot>(path(Cambridge)),
    officialFetch(`${cambridgeUrl}/api/views/${cambridgeDataset}.json`),
  ]);
  const metadata = (await metaResponse.json()) as { rowsUpdatedAt?: number };
  if (!metadata.rowsUpdatedAt) throw new Error("Cambridge did not provide a dataset update date.");
  const publishedAt = new Date(metadata.rowsUpdatedAt * 1000).toISOString();
  const sourceVersion = `${cambridgeDataset}/${publishedAt}/${version}`;
  if (apply && prior?.version === sourceVersion)
    return { status: "unchanged", fiscalYear: prior.fiscalYear, matched: prior.rows.length };
  const resource = `${cambridgeUrl}/resource/${cambridgeDataset}.json`;
  const latest = new URLSearchParams({ $select: "max(yearofassessment) as fiscal_year" });
  const [latestYear] = (await (await officialFetch(`${resource}?${latest}`)).json()) as {
    fiscal_year: string;
  }[];
  const fiscalYear = Number(latestYear?.fiscal_year);
  if (
    !Number.isInteger(fiscalYear) ||
    fiscalYear < 2027 ||
    (prior && fiscalYear < prior.fiscalYear)
  )
    throw new Error("Cambridge returned an unexpected assessment year.");
  const query = new URLSearchParams({
    $select: "gisid,systems_heatfuel",
    $where: `yearofassessment = ${fiscalYear}`,
    $limit: "50000",
  });
  const [sourceResponse, catalog] = await Promise.all([
    officialFetch(`${resource}?${query}`),
    readCatalog(Cambridge, version),
  ]);
  const source = (await sourceResponse.json()) as { gisid?: string; systems_heatfuel?: string }[];
  if (source.length < 1000 || source.length >= 50000)
    throw new Error("Cambridge returned an incomplete assessment export.");
  // GISID is the MassGIS assessment ID, including the unit suffix where applicable.
  const { rows, known } = matchBulkParcelFuels(
    source.map((row) => ({
      id: normalizeId(row.gisid ?? ""),
      fuel: cambridgeFuels.get(row.systems_heatfuel ?? ""),
    })),
    catalog,
  );
  if (!rows.length) throw new Error("Cambridge fuel records did not match the active catalog.");
  if (apply) {
    const data: FuelSnapshot = {
      version: sourceVersion,
      fiscalYear,
      publishedAt,
      sourceUrl: `${cambridgeUrl}/d/${cambridgeDataset}`,
      rows,
    };
    const { error } = await storage().upload(path(Cambridge), gzipSync(JSON.stringify(data)), {
      upsert: true,
      contentType: "application/gzip",
      cacheControl: "60",
    });
    if (error) throw new Error("Could not publish the Cambridge fuel snapshot.");
    cache.delete(Cambridge);
  }
  return {
    status: apply ? "published" : "tested",
    fiscalYear,
    sourceRows: source.length,
    known,
    matched: rows.length,
  };
}

export async function refreshBostonElectricFuel({ apply }: { apply: boolean }) {
  const [version, prior, metadata] = await Promise.all([
    activeCatalog(Boston),
    download<FuelSnapshot>(path(Boston)),
    officialFetch(bostonCatalog).then((response) => response.json()),
  ]);
  const files = metadata.result.resources as {
    format: string;
    id: string;
    url: string;
    last_modified?: string;
  }[];
  const file = files
    .flatMap((item) => {
      const url = new URL(item.url);
      const year = url.pathname.match(/\/fy(20\d{2})-property-assessment-data/i)?.[1];
      return item.format === "CSV" && url.origin === "https://data.boston.gov" && year
        ? [{ url: url.href, fiscalYear: Number(year), id: item.id, updated: item.last_modified }]
        : [];
    })
    .sort((a, b) => b.fiscalYear - a.fiscalYear)[0];
  if (!file) throw new Error("Boston's assessment download could not be found.");
  if (!file.updated || (prior && file.fiscalYear < prior.fiscalYear))
    throw new Error("Boston returned an unconfirmed assessment release.");
  const publishedAt = new Date(
    /(?:Z|[+-]\d\d:\d\d)$/i.test(file.updated) ? file.updated : file.updated + "Z",
  ).toISOString();
  const sourceVersion = `${file.id}/${publishedAt}/${version}`;
  if (apply && prior?.version === sourceVersion && prior.heatingSystems !== undefined)
    return {
      status: "unchanged",
      fiscalYear: prior.fiscalYear,
      matched: prior.rows.length,
      heatingSystems: prior.heatingSystems,
    };
  const [body, catalog] = await Promise.all([
    officialFetch(file.url, 90_000).then((response) => response.text()),
    readCatalog(Boston, version),
  ]);
  const [headers, ...records] = parseCsv(body);
  const pid = headers?.indexOf("PID") ?? -1;
  const heatType = headers?.indexOf("HEAT_TYPE") ?? -1;
  if (pid < 0 || heatType < 0)
    throw new Error("Boston's assessment export is missing expected fields.");
  const { known, rows } = matchBulkParcelFuels(
    records.map((row) => ({
      id: normalizeId(row[pid] ?? ""),
      fuel: row[heatType]?.trim() === "E - Electric" ? "electricity" : undefined,
    })),
    catalog,
  );
  if (!rows.length) throw new Error("Boston Electric records did not match the active catalog.");
  const equipment = new Map([
    ["E - Electric", "Electric heating"],
    ["F - Forced Hot Air", "Forced hot air"],
    ["P - Heat Pump", "Heat pump"],
    ["S - Space Heat", "Space heating"],
    ["W - Ht Water/Steam", "Hot water or steam"],
  ]);
  const heating = matchBulkAssessmentValues(
    records.map((row) => ({
      id: normalizeId(row[pid] ?? ""),
      value: equipment.get(row[heatType]?.trim() ?? ""),
    })),
    catalog,
  ).rows;
  if (apply) {
    await saveCardSupplement(
      storage(),
      "heating-bulk",
      Boston,
      Object.fromEntries(
        heating.map(([key, value]) => [
          key,
          { value, checkedAt: publishedAt, sourceUrl: file.url },
        ]),
      ),
    );
    const snapshot: FuelSnapshot = {
      version: sourceVersion,
      fiscalYear: file.fiscalYear,
      publishedAt,
      sourceUrl: file.url,
      rows,
      heatingSystems: heating.length,
    };
    const { error } = await storage().upload(path(Boston), gzipSync(JSON.stringify(snapshot)), {
      upsert: true,
      contentType: "application/gzip",
      cacheControl: "60",
    });
    if (error) throw new Error("Could not publish the Boston Electric fuel snapshot.");
    cache.delete(Boston);
  }
  return {
    status: apply ? "published" : "tested",
    fiscalYear: file.fiscalYear,
    electricRows: known,
    matched: rows.length,
    heatingSystems: heating.length,
  };
}
