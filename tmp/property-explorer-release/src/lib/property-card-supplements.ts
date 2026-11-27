import { promisify } from "node:util";
import { gzip, gunzip } from "node:zlib";
import { z } from "zod";

const entry = z.object({
  value: z.string().nullable(),
  checkedAt: z.string().datetime({ offset: true }),
  sourceUrl: z.string().optional(),
});
const supplement = z.record(z.string(), entry);
export type CardSupplement = z.infer<typeof supplement>;
type Kind = "owners" | "heating" | "heating-bulk";
type Bucket = {
  download: (path: string) => PromiseLike<{ data: Blob | null; error: { message: string } | null }>;
  upload: (
    path: string,
    body: Buffer,
    options: { contentType: string; cacheControl: string; upsert: boolean },
  ) => PromiseLike<{ error: { message: string } | null }>;
};
const pathFor = (kind: Kind, townId: number) => `card-details/v1/${kind}/${townId}.json.gz`;
const unzip = promisify(gunzip);
const zip = promisify(gzip);

export async function readCardSupplement(
  bucket: Bucket,
  kind: Kind,
  townId: number,
): Promise<CardSupplement> {
  const { data, error } = await bucket.download(pathFor(kind, townId));
  if (error) {
    const status = "statusCode" in error ? String(error.statusCode) : "";
    if (status === "404" || /object not found|not_found/i.test(error.message)) return {};
    throw new Error(`Could not read the saved property card ${kind}.`);
  }
  if (!data) throw new Error(`The stored property card ${kind} were empty.`);
  return supplement.parse(
    JSON.parse((await unzip(Buffer.from(await data.arrayBuffer()))).toString("utf8")),
  );
}

export async function saveCardSupplement(
  bucket: Bucket,
  kind: Kind,
  townId: number,
  updates: CardSupplement,
) {
  if (!Object.keys(updates).length) return 0;
  const saved = await readCardSupplement(bucket, kind, townId);
  let changed = 0;
  for (const [key, next] of Object.entries(updates)) {
    const prior = saved[key];
    if (
      prior &&
      (Date.parse(prior.checkedAt) >= Date.parse(next.checkedAt) || (prior.value && !next.value))
    )
      continue;
    saved[key] = next;
    changed++;
  }
  if (changed) {
    const data = await zip(JSON.stringify(saved));
    const { error } = await bucket.upload(pathFor(kind, townId), data, {
      contentType: "application/gzip",
      cacheControl: "60",
      upsert: true,
    });
    if (error) throw new Error(`Could not publish the saved property card ${kind}.`);
  }
  return changed;
}
