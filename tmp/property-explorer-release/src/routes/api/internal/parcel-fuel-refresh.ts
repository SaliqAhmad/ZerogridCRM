import { timingSafeEqual } from "node:crypto";
import { createFileRoute } from "@tanstack/react-router";
import { refreshCambridgeFuel } from "@/lib/bulk-parcel-fuel.server";
import { backfillTownAssessorFuel } from "@/lib/assessor-fuel-backfill.server";

export const Route = createFileRoute("/api/internal/parcel-fuel-refresh")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const secret = process.env["CRON_SECRET"];
        const supplied = Buffer.from(request.headers.get("authorization") ?? "");
        const expected = Buffer.from(`Bearer ${secret ?? ""}`);
        const headers = { "cache-control": "no-store" };
        if (!secret || supplied.length !== expected.length || !timingSafeEqual(supplied, expected))
          return new Response(null, { status: 401, headers });

        try {
          if (new URL(request.url).searchParams.get("source") === "cambridge")
            return Response.json(await refreshCambridgeFuel({ apply: true }), { headers });
          const townId = new Date().getUTCDate() % 2 === 1 ? 160 : 57;
          return Response.json(
            { townId, ...(await backfillTownAssessorFuel(townId, undefined, 32)) },
            { headers },
          );
        } catch (error) {
          console.error("Scheduled parcel fuel refresh failed", error);
          return Response.json({ status: "failed" }, { status: 502, headers });
        }
      },
    },
  },
});
