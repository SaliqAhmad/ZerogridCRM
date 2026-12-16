import { expect, it } from "vitest";
import {
  distanceMeters,
  distanceLabel,
  fieldQueue,
  householdDestinations,
  type FieldRecord,
  type Position,
} from "./canvassing";

const start: Position = [-71.3, 42.6];
const points = new Map<string, Position>([
  ["near", [-71.3, 42.601]],
  ["far", [-71.3, 42.61]],
]);
const door = (id: string, key: string, extra: Partial<FieldRecord> = {}): FieldRecord => ({
  id,
  address: null,
  name: id,
  followupDue: false,
  outcome: "not_contacted",
  directKey: key,
  parcelKeys: [key],
  ...extra,
});
it("uses straight-line distance with US units", () => {
  expect(distanceMeters(start, start)).toBe(0);
  expect(distanceMeters(start, points.get("near")!)).toBeCloseTo(111.19, 1);
  expect(distanceLabel(30.48)).toBe("100 ft");
  expect(distanceLabel(1609.344)).toBe("1.0 mi");
});
it("prioritizes due returns, then nearest homes without disturbing the original queue", () => {
  const records = [
    door("1", "far"),
    door("2", "near"),
    door("3", "far", { followupDue: true, outcome: "follow_up" }),
  ];
  expect(fieldQueue(records, points, new Set(), new Set(), start).map((s) => s.record.id)).toEqual([
    "3",
    "2",
    "1",
  ]);
  expect(
    fieldQueue(records, points, new Set(), new Set(), null).map((s) => [s.record.id, s.distance]),
  ).toEqual([
    ["3", null],
    ["1", null],
    ["2", null],
  ]);
});
it("protects all units on blocked parcels and linked records while tracking visits per unit", () => {
  const records = [
    door("1", "near"),
    door("2", "near"),
    door("3", "far"),
    door("4", "near", { parcelKeys: ["near", "far"] }),
  ];
  expect(
    fieldQueue(records, points, new Set(["far"]), new Set(["1"]), start).map((s) => s.record.id),
  ).toEqual(["2"]);
});
it("omits conversions, closed outcomes, missing geometry and future follow-ups", () => {
  const records = [
    "converted",
    "not_interested",
    "interested",
    "follow_up",
    "visited",
    "contacted",
  ].map((outcome) => door(outcome, "near", { outcome }));
  records.push(door("a", "missing"), door("b", "near", { directKey: null }));
  expect(fieldQueue(records, points, new Set(), new Set(), null)).toEqual([]);
});

it("offers directions to contacted and previously visited households while excluding blocked or closed assignments", () => {
  const records = [
    door("contacted", "near", { outcome: "contacted" }),
    door("visited", "far", { outcome: "visited" }),
    door("follow", "near", { outcome: "follow_up" }),
    door("converted", "near", { outcome: "converted" }),
    door("declined", "near", { outcome: "not_interested" }),
  ];
  expect(householdDestinations(records, points, new Set(), start).map((x) => x.record.id)).toEqual([
    "contacted",
    "visited",
    "follow",
  ]);
  expect(
    householdDestinations(records, points, new Set(["near"]), start).map((x) => x.record.id),
  ).toEqual(["visited"]);
  expect(
    householdDestinations(
      [door("linked", "absent", { directKey: null, parcelKeys: ["near"] })],
      points,
      new Set(),
      null,
    )[0]?.point,
  ).toEqual(points.get("near"));
});
