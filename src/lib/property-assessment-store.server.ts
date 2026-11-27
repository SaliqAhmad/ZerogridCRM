import { createHash } from "node:crypto";
import { promisify } from "node:util";
import { gzip, gunzip } from "node:zlib";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import type { AssessorRecord } from "./assessor";
import { TOWN_PARCEL_BUCKET } from "./parcel-town-snapshot";

const zip = promisify(gzip);
const unzip = promisify(gunzip);
type AssessmentFields = Record<string, string>;
export type StoredAssessmentChunk = {
  sourceUrl: string;
  checkedAt: string;
  records: Record<string, AssessmentFields>;
};

const bucket = () => getSupabaseAdmin().storage.from(TOWN_PARCEL_BUCKET);
const massGisPath = (townId: number, version: string, chunk: number) =>
  `assessor/v1/massgis/${townId}/${version}/${chunk}.json.gz`;
const municipalPath = (key: string) =>
  `assessor/v1/municipal/${createHash("sha256").update(key).digest("hex")}.json.gz`;
const manifestPath = (townId: number, version: string) =>
  `assessor/v1/massgis/${townId}/${version}/manifest.json.gz`;
type AssessmentManifest = {
  sourceUrl: string;
  checkedAt: string;
  matched: number;
  chunks: number;
  conflicts: number;
};

async function read<T>(path: string): Promise<T | null> {
  const { data, error } = await bucket().download(path);
  if (
    error &&
    !/object not found|not_found/i.test(error.message) &&
    !("statusCode" in error && String(error.statusCode) === "404")
  )
    throw new Error("Could not read the saved assessment.");
  if (!data) return null;
  return JSON.parse((await unzip(Buffer.from(await data.arrayBuffer()))).toString("utf8")) as T;
}

async function save(path: string, data: unknown) {
  const { error } = await bucket().upload(path, await zip(JSON.stringify(data)), {
    contentType: "application/gzip",
    upsert: true,
    cacheControl: "60",
  });
  if (error) throw new Error("Could not publish the saved assessment.");
}

export const readMassGisAssessmentChunk = (townId: number, version: string, chunk: number) =>
  read<StoredAssessmentChunk>(massGisPath(townId, version, chunk));

export const saveMassGisAssessmentChunk = (
  townId: number,
  version: string,
  chunk: number,
  data: StoredAssessmentChunk,
) => save(massGisPath(townId, version, chunk), data);

export async function readMunicipalAssessment(key: string) {
  const saved = await read<{ key: string; record: AssessorRecord }>(municipalPath(key));
  return saved?.key === key ? saved.record : null;
}

export const saveMunicipalAssessment = (key: string, record: AssessorRecord) =>
  save(municipalPath(key), { key, record });

export const readAssessmentManifest = (townId: number, version: string) =>
  read<AssessmentManifest>(manifestPath(townId, version));

export const saveAssessmentManifest = (
  townId: number,
  version: string,
  manifest: AssessmentManifest,
) => save(manifestPath(townId, version), manifest);
