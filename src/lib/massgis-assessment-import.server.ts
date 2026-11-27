import { unzipSync } from "fflate";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { MUNICIPALITY_SERVICE } from "./parcels";
import { readStoredPropertyCatalog } from "./parcel-town-snapshot.server";
import { TOWN_PARCEL_BUCKET } from "./parcel-town-snapshot";
import { saveCardSupplement, type CardSupplement } from "./property-card-supplements";
import {
  readAssessmentManifest,
  readMassGisAssessmentChunk,
  saveAssessmentManifest,
  saveMassGisAssessmentChunk,
  type StoredAssessmentChunk,
} from "./property-assessment-store.server";

export function parseMassGisAssessments(data: Uint8Array, encoding: string) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const count = view.getUint32(4, true);
  const header = view.getUint16(8, true);
  const length = view.getUint16(10, true);
  if (header < 33 || !length || header + count * length > data.length)
    throw new Error("The assessor table is incomplete.");
  const decoder = new TextDecoder(encoding);
  const columns: { name: string; start: number; width: number }[] = [];
  let start = 1;
  for (let position = 32; position + 31 < header && data[position] !== 13; position += 32) {
    const name = decoder.decode(data.subarray(position, position + 11)).split("\0")[0]!;
    const width = data[position + 16]!;
    if (!width || start + width > length) throw new Error("Invalid MassGIS assessor column.");
    columns.push({ name, start, width });
    start += width;
  }
  if (
    !["TOWN_ID", "LOC_ID", "PROP_ID", "OWNER1"].every((name) =>
      columns.some((column) => column.name === name),
    )
  )
    throw new Error("MassGIS assessor identity columns were missing.");
  const rows: Record<string, string>[] = [];
  for (let offset = header; offset < header + count * length; offset += length) {
    if (data[offset] !== 32) continue;
    rows.push(
      Object.fromEntries(
        columns.map(({ name, start, width }) => [
          name,
          decoder.decode(data.subarray(offset + start, offset + start + width)).trim(),
        ]),
      ),
    );
  }
  return rows;
}

async function townArchive(townId: number) {
  const params = new URLSearchParams({
    f: "json",
    where: `TOWN_ID=${townId}`,
    outFields: "SHAPE_LINK",
    returnGeometry: "false",
  });
  const directory = await fetch(`${MUNICIPALITY_SERVICE}/query?${params}`, {
    signal: AbortSignal.timeout(15_000),
  });
  if (!directory.ok) throw new Error("Could not read the MassGIS download directory.");
  const result = (await directory.json()) as {
    features?: { attributes?: { SHAPE_LINK?: string } }[];
  };
  const link = new URL(result.features?.[0]?.attributes?.SHAPE_LINK ?? "");
  const prefix = "/download.massgis.digital.mass.gov/shapefiles/l3parcels/";
  if (link.origin !== "https://s3.us-east-1.amazonaws.com" || !link.pathname.startsWith(prefix))
    throw new Error("The MassGIS download link did not match the official archive.");
  return link;
}

async function downloadTownAssessments(townId: number, link: URL) {
  const response = await fetch(link, { signal: AbortSignal.timeout(45_000), redirect: "error" });
  if (!response.ok) throw new Error("Could not download the MassGIS assessor archive.");
  const responseDate = new Date(response.headers.get("last-modified") ?? "");
  if (!Number.isFinite(responseDate.getTime()))
    throw new Error("The assessor archive has no source date.");
  const pattern = new RegExp(
    `(?:^|/)M${String(townId).padStart(3, "0")}Assess_[^/]+\\.(dbf|cpg)$`,
    "i",
  );
  const files = unzipSync(new Uint8Array(await response.arrayBuffer()), {
    filter: ({ name, originalSize }) => pattern.test(name) && originalSize <= 180_000_000,
  });
  const dbf = Object.entries(files).find(([name]) => /\.dbf$/i.test(name))?.[1];
  const cpg = Object.entries(files).find(([name]) => /\.cpg$/i.test(name))?.[1];
  if (!dbf) throw new Error("The MassGIS archive did not contain the assessor table.");
  const encoding = cpg ? new TextDecoder().decode(cpg).trim() : "windows-1252";
  return {
    sourceUrl: link.href,
    checkedAt: responseDate.toISOString(),
    rows: parseMassGisAssessments(
      dbf,
      encoding === "65001" || /^utf-?8$/i.test(encoding) ? "utf-8" : "windows-1252",
    ),
  };
}

export async function refreshMassGisAssessments(townId: number) {
  const catalog = await readStoredPropertyCatalog(townId);
  if (!catalog) throw new Error("The saved property catalog is unavailable.");
  const [link, previous] = await Promise.all([
    townArchive(townId),
    readAssessmentManifest(townId, catalog.version),
  ]);
  if (previous?.sourceUrl === link.href) {
    const status = await fetch(link, {
      method: "HEAD",
      headers: { "if-modified-since": new Date(previous.checkedAt).toUTCString() },
      signal: AbortSignal.timeout(12_000),
      redirect: "error",
    }).catch(() => null);
    const modified = Date.parse(status?.headers.get("last-modified") ?? "");
    if (status?.status === 304 || (status?.ok && modified <= Date.parse(previous.checkedAt)))
      return { matched: previous.matched, chunks: previous.chunks, conflicts: previous.conflicts };
  }
  const source = await downloadTownAssessments(townId, link);
  const index = new Map<string, Record<string, string>>();
  const conflicts = new Set<string>();
  for (const row of source.rows) {
    if (Number(row["TOWN_ID"]) !== townId || !row["LOC_ID"] || !row["PROP_ID"]) continue;
    const key = JSON.stringify([townId, row["LOC_ID"], row["PROP_ID"]]);
    if (conflicts.has(key)) continue;
    const prior = index.get(key);
    if (prior && JSON.stringify(prior) !== JSON.stringify(row)) {
      index.delete(key);
      conflicts.add(key);
    } else index.set(key, row);
  }
  const chunks = new Map<number, StoredAssessmentChunk>();
  const owners: CardSupplement = {};
  for (const [, key, , , , , chunk] of catalog.rows) {
    if (!key) continue;
    const fields = index.get(key);
    if (!fields) continue;
    const current = chunks.get(chunk) ?? {
      sourceUrl: source.sourceUrl,
      checkedAt: source.checkedAt,
      records: {},
    };
    current.records[key] = fields;
    chunks.set(chunk, current);
    owners[key] = {
      value: fields["OWNER1"] || null,
      sourceUrl: source.sourceUrl,
      checkedAt: source.checkedAt,
    };
  }
  if (!chunks.size) throw new Error("No official assessments matched the saved property catalog.");
  const entries = [...chunks];
  for (let index = 0; index < entries.length; index += 6) {
    await Promise.all(
      entries.slice(index, index + 6).map(async ([chunk, data]) => {
        const prior = await readMassGisAssessmentChunk(townId, catalog.version, chunk);
        if (prior && prior.checkedAt >= data.checkedAt) return;
        if (prior) data.records = { ...prior.records, ...data.records };
        await saveMassGisAssessmentChunk(townId, catalog.version, chunk, data);
      }),
    );
  }
  await saveCardSupplement(
    getSupabaseAdmin().storage.from(TOWN_PARCEL_BUCKET),
    "owners",
    townId,
    owners,
  );
  const counts = {
    matched: Object.keys(owners).length,
    chunks: chunks.size,
    conflicts: conflicts.size,
  };
  await saveAssessmentManifest(townId, catalog.version, {
    ...counts,
    checkedAt: source.checkedAt,
    sourceUrl: source.sourceUrl,
  });
  return counts;
}
