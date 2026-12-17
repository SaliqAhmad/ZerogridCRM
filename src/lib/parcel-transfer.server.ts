import { gzip } from "node:zlib";
import { promisify } from "node:util";

const compress = promisify(gzip);

export async function compressDirectory(json: string) {
  return (await compress(json)).toString("base64");
}

// Only completed public MassGIS geometry, never assignments or contact data.
const recent = new Map<string, { expires: number; payload: string }>();

export async function cachedLiveViewport(
  key: string,
  read: () => Promise<{ payload: string; complete: boolean }>,
) {
  const hit = recent.get(key);
  if (hit && hit.expires > Date.now()) return hit.payload;
  const { payload, complete } = await read();
  if (complete && payload.length <= 500_000) {
    if (recent.size >= 16) recent.delete(recent.keys().next().value!);
    recent.set(key, { expires: Date.now() + 60_000, payload });
  }
  return payload;
}
