import type { Position } from "@/lib/canvassing";

// Great-circle movement keeps diagonal steps the same distance as cardinal steps.
export function moveSimulation([lng, lat]: Position, bearing: number, meters: number): Position {
  const rad = Math.PI / 180;
  const distance = meters / 6371000;
  const heading = bearing * rad;
  const start = lat * rad;
  const end = Math.asin(
    Math.sin(start) * Math.cos(distance) + Math.cos(start) * Math.sin(distance) * Math.cos(heading),
  );
  const longitude =
    lng * rad +
    Math.atan2(
      Math.sin(heading) * Math.sin(distance) * Math.cos(start),
      Math.cos(distance) - Math.sin(start) * Math.sin(end),
    );
  return [longitude / rad, end / rad];
}
