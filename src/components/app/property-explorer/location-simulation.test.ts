import { expect, it } from "vitest";
import { distanceMeters, type Position } from "@/lib/canvassing";
import { moveSimulation } from "./location-simulation";
import { isValidMassachusettsPosition } from "@/lib/field-route";

const start: Position = [-71.3162, 42.6334];
it.each([0, 45, 90, 135, 180, 225, 270, 315])("moves 10 metres at bearing %s", (bearing) => {
  const end = moveSimulation(start, bearing, 10);
  expect(distanceMeters(start, end)).toBeCloseTo(10, 4);
  expect(isValidMassachusettsPosition(end)).toBe(true);
});
it("moves north, east, south and west on the expected axes", () => {
  expect(moveSimulation(start, 0, 10)[1]).toBeGreaterThan(start[1]);
  expect(moveSimulation(start, 90, 10)[0]).toBeGreaterThan(start[0]);
  expect(moveSimulation(start, 180, 10)[1]).toBeLessThan(start[1]);
  expect(moveSimulation(start, 270, 10)[0]).toBeLessThan(start[0]);
});
