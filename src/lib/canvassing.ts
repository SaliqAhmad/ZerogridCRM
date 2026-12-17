export const doorActions = [
  "visited",
  "missed",
  "flyer",
  "interested",
  "not_interested",
  "follow_up",
  "block",
] as const;
export type DoorAction = (typeof doorActions)[number];
export const doorLabels: Record<DoorAction, string> = {
  visited: "Visited",
  missed: "No one home",
  flyer: "Left flyer",
  interested: "Interested",
  not_interested: "Not interested",
  follow_up: "Come back later",
  block: "Do Not Knock",
};

export type Position = [number, number];
export function distanceMeters([lng, lat]: Position, [x, y]: Position) {
  const rad = Math.PI / 180;
  const a =
    Math.sin(((lat - y) * rad) / 2) ** 2 +
    Math.cos(lat * rad) * Math.cos(y * rad) * Math.sin(((lng - x) * rad) / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(Math.min(1, a)));
}

export function distanceLabel(meters: number) {
  return meters < 161
    ? Math.round(meters * 3.28084) + " ft"
    : (meters / 1609.344).toFixed(1) + " mi";
}

export type FieldRecord = {
  id: string;
  address: string | null;
  name: string;
  followupDue: boolean;
  outcome?: string;
  unit?: string | null;
  parcelKeys: string[];
  directKey?: string | null;
  observedUpdate?: string | undefined;
};

export function fieldQueue(
  records: FieldRecord[],
  points: Map<string, Position>,
  blocked: Set<string>,
  visited: Set<string>,
  position: Position | null,
) {
  return records
    .flatMap((record) => {
      const key = record.directKey;
      if (
        !key ||
        record.parcelKeys.some((k) => blocked.has(k)) ||
        blocked.has(key) ||
        visited.has(record.id) ||
        record.outcome === "converted" ||
        record.outcome === "not_interested" ||
        record.outcome === "interested" ||
        (!record.followupDue && record.outcome !== "not_contacted")
      )
        return [];
      const point = points.get(key);
      return point
        ? [{ record, point, distance: position ? distanceMeters(position, point) : null }]
        : [];
    })
    .sort(
      (a, b) =>
        Number(b.record.followupDue) - Number(a.record.followupDue) ||
        (a.distance ?? 0) - (b.distance ?? 0),
    );
}

// Directions remain available for follow-up visits after first contact.
export function householdDestinations(
  records: FieldRecord[],
  points: Map<string, Position>,
  blocked: Set<string>,
  position: Position | null,
) {
  return records.flatMap((record) => {
    if (
      record.outcome === "converted" ||
      record.outcome === "not_interested" ||
      record.parcelKeys.some((key) => blocked.has(key))
    )
      return [];
    const key = record.directKey ?? record.parcelKeys.find((key) => points.has(key));
    if (!key || blocked.has(key)) return [];
    const point = points.get(key);
    return point
      ? [{ record, point, distance: position ? distanceMeters(position, point) : null }]
      : [];
  });
}
