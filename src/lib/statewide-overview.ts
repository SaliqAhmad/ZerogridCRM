import type { TownMapParcel, TownMapPoint } from "./town-map-overview";

type Revision = { town_id: number; version: string; record_count: number };

// Do not use an aggregate after any town refreshes.
export async function statewidePath(towns: Revision[]) {
  if (towns.length !== 351 || new Set(towns.map((t) => t.town_id)).size !== 351)
    throw Error("Incomplete statewide snapshot");
  const data = [...towns]
    .sort((a, b) => a.town_id - b.town_id)
    .map((t) => [t.town_id, t.version, t.record_count]);
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(data)),
  );
  const key = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  return "overview/statewide/v1/" + key + ".json.gz";
}

export type GridCell = [number, number, number];

// Only municipality-scale density is stored, with no addresses, identifiers or CRM data.
export function residentialGrid(points: TownMapParcel[]): GridCell[] {
  const seen = new Set<string>();
  const cells = new Map<string, GridCell>();
  for (const p of points) {
    if (p.category !== "residential" || seen.has(p.footprint)) continue;
    seen.add(p.footprint);
    const [lng, lat] = p.location;
    if (!Number.isFinite(lng) || !Number.isFinite(lat) || !p.footprint)
      throw Error("Invalid map point");
    const x = Math.floor(lng * 50),
      y = Math.floor(lat * 50);
    const key = x + "," + y;
    const cell = cells.get(key);
    if (cell) cell[2]++;
    else cells.set(key, [x, y, 1]);
  }
  return [...cells.values()];
}

export function gridMarkers(cells: GridCell[]): TownMapPoint[] {
  return cells.map(([x, y, count]) => ({
    footprint: "grid:" + x + "," + y,
    location: [(x + 0.5) / 50, (y + 0.5) / 50],
    category: "residential",
    fuel: "unknown",
    count,
  }));
}
