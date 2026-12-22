import type { TownMapMarkers } from "@/lib/town-map-overview";

type OverviewMarker = TownMapMarkers["features"][number];
const compactNumber = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

export const mobileOverviewZoom = (zoom: number) => Math.floor(zoom * 2) / 2;

function worldPoint([lng, lat]: number[], size: number) {
  const sin = Math.sin((Math.max(-85, Math.min(85, lat!)) * Math.PI) / 180);
  return [
    ((lng! + 180) / 360) * size,
    (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size,
  ] as const;
}

/** Build stable display groups in world pixels, not screen bins that shift during a pan. */
export function compactMobileOverview(markers: TownMapMarkers, zoom: number): TownMapMarkers {
  const spacing = 42;
  const worldSize = 512 * 2 ** mobileOverviewZoom(zoom);
  const buckets = new Map<string, Group[]>();
  const groups: Group[] = [];
  const used = new Set<string>();

  type Group = { marker: OverviewMarker; x: number; y: number; count: number; members: number };
  const ordered = [...markers.features].sort(
    (a, b) =>
      b.properties.count - a.properties.count ||
      a.properties.footprint.localeCompare(b.properties.footprint),
  );
  for (const marker of ordered) {
    const { footprint, count } = marker.properties;
    if (used.has(footprint)) continue;
    used.add(footprint);
    const [x, y] = worldPoint(marker.geometry.coordinates, worldSize);
    const col = Math.floor(x / spacing);
    const row = Math.floor(y / spacing);
    let nearest: Group | undefined;
    let best = spacing * spacing;
    for (let i = col - 1; i <= col + 1; i++) {
      for (let j = row - 1; j <= row + 1; j++) {
        for (const group of buckets.get(`${i}:${j}`) ?? []) {
          const distance = (group.x - x) ** 2 + (group.y - y) ** 2;
          if (distance < best) {
            nearest = group;
            best = distance;
          }
        }
      }
    }
    if (nearest) {
      nearest.count += count;
      nearest.members++;
    } else {
      const group = { marker, x, y, count, members: 1 };
      groups.push(group);
      const key = `${col}:${row}`;
      const bucket = buckets.get(key);
      if (bucket) bucket.push(group);
      else buckets.set(key, [group]);
    }
  }

  return {
    type: "FeatureCollection",
    features: groups.map(({ marker, count, members }) => {
      const { footprint } = marker.properties;
      const regional = footprint.startsWith("grid:");
      return {
        ...marker,
        properties: {
          ...marker.properties,
          footprint:
            members > 1 ? `${regional ? "grid:" : ""}mobile-cluster:${footprint}` : footprint,
          count,
          ...(count > 1 || regional ? { shortCount: compactNumber.format(count) } : {}),
        },
      };
    }),
  };
}

export type StreetMapPoint = { footprint: string; x: number; y: number };

/** Keep separated pins at their real location; only merge targets that would overlap on a phone. */
export function groupStreetMapPoints<T extends StreetMapPoint>(points: T[], spacing = 44): T[][] {
  const cells = new Map<string, T[][]>();
  const groups: T[][] = [];
  const ordered = [...points].sort(
    (a, b) => a.x - b.x || a.y - b.y || a.footprint.localeCompare(b.footprint),
  );
  const seen = new Set<string>();
  for (const point of ordered) {
    if (seen.has(point.footprint)) continue;
    seen.add(point.footprint);
    const col = Math.floor(point.x / spacing);
    const row = Math.floor(point.y / spacing);
    let closest: T[] | undefined;
    let distance = spacing;
    for (let x = col - 1; x <= col + 1; x++) {
      for (let y = row - 1; y <= row + 1; y++) {
        for (const group of cells.get(x + ":" + y) ?? []) {
          const anchor = group[0]!;
          const separation = Math.hypot(point.x - anchor.x, point.y - anchor.y);
          if (separation >= distance) continue;
          closest = group;
          distance = separation;
        }
      }
    }
    if (closest) {
      closest.push(point);
    } else {
      const group = [point];
      groups.push(group);
      const key = col + ":" + row;
      const local = cells.get(key) ?? [];
      local.push(group);
      cells.set(key, local);
    }
  }
  return groups.filter((members) => members.length > 1);
}

export type MobileTapCandidate<T> = {
  target: T;
  id: string;
  distance: number;
  direct: boolean;
};

/** Prefer the pin actually tapped, then the parcel under the finger. Never guess between neighbors. */
export function resolveMobileTap<T>(
  candidates: MobileTapCandidate<T>[],
  parcel?: { target: T; id: string },
): { target?: T; ambiguous?: boolean; choices?: T[] } {
  const unique = new Map<string, MobileTapCandidate<T>>();
  for (const candidate of candidates) {
    const previous = unique.get(candidate.id);
    if (!previous || candidate.distance < previous.distance) unique.set(candidate.id, candidate);
    else if (candidate.direct && !previous.direct)
      unique.set(candidate.id, { ...previous, direct: true });
  }
  const ordered = [...unique.values()].sort((a, b) => a.distance - b.distance);
  const [first, second] = ordered;
  if (!first || first.distance > 16) return parcel ? { target: parcel.target } : {};
  const clearLead = !second || second.distance - first.distance >= 4;
  if (first.direct && first.distance <= 7 && clearLead) return { target: first.target };
  if (parcel) return { target: parcel.target };
  if (clearLead) return { target: first.target };
  return {
    ambiguous: true,
    choices: ordered.filter(({ distance }) => distance <= 16).map(({ target }) => target),
  };
}
