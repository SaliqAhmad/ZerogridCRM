import type { HouseholdMarker } from "@/lib/household-sales";

// One 24px path per status, shared by the map sprite, canvas fallback and badges.
export const paths: Record<HouseholdMarker, string> = {
  attempted: "M5 21V3h14v18M2 21h20M14 12h2",
  blocked: "M2 12a10 10 0 1 0 20 0a10 10 0 1 0-20 0M5 5l14 14",
  not_contacted: "M8 7a4 4 0 1 0 8 0a4 4 0 1 0-8 0M4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2",
  contacted: "M4 3h4l2 5-3 2q2 5 7 7l2-3 5 2v4q0 2-4 1Q5 18 3 6Q3 3 4 3Z",
  visited: "M12 22Q4 14 4 9a8 8 0 0 1 16 0q0 5-8 13ZM9 9a3 3 0 1 0 6 0a3 3 0 1 0-6 0",
  follow_up: "M2 12a10 10 0 1 0 20 0a10 10 0 1 0-20 0M12 6v6l4 2",
  interested: "M12 2l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1Z",
  not_interested: "M5 5l14 14M19 5 5 19",
  converted: "M4 12l5 5L20 6",
  lead: "M4 12l5 5L20 6",
  project: "M3 7h18v14H3ZM8 7V3h8v4M3 12h18M12 12v3",
  customer: "M2 11 12 2l10 9M5 9v12h14V9M9 14l2 2 4-4",
  restricted: "M5 10h14v11H5ZM8 10V7a4 4 0 0 1 8 0v3M12 14v3",
  mixed: "M2 7l10-5 10 5-10 5ZM2 12l10 5 10-5M2 17l10 5 10-5",
};

const glyphs = new Map<HouseholdMarker, Path2D>();
export function drawStatusGlyph(
  ctx: CanvasRenderingContext2D,
  status: HouseholdMarker,
  x: number,
  y: number,
  size: number,
) {
  let glyph = glyphs.get(status);
  if (!glyph) {
    glyph = new Path2D(paths[status]);
    glyphs.set(status, glyph);
  }
  ctx.save();
  ctx.translate(x - size / 2, y - size / 2);
  ctx.scale(size / 24, size / 24);
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 2.6;
  ctx.lineJoin = ctx.lineCap = "round";
  ctx.stroke(glyph);
  ctx.restore();
}
