import { timingSafeEqual } from "node:crypto";
import { createFileRoute } from "@tanstack/react-router";
import {
  monthlyHouseholdTown,
  refreshMonthlyHousehold,
} from "@/lib/monthly-household-refresh.server";

export const Route = createFileRoute("/api/internal/monthly-household-refresh/$slot")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const secret = process.env["CRON_SECRET"];
        const supplied = Buffer.from(request.headers.get("authorization") ?? "");
        const expected = Buffer.from(`Bearer ${secret ?? ""}`);
        const headers = { "cache-control": "no-store" };
        if (!secret || supplied.length !== expected.length || !timingSafeEqual(supplied, expected))
          return new Response(null, { status: 401, headers });

        const townId = monthlyHouseholdTown(new Date().getUTCDate(), Number(params.slot));
        if (!townId) return new Response(null, { status: 204, headers });
        try {
          return Response.json(await refreshMonthlyHousehold(townId), { headers });
        } catch (error) {
          console.error(`Monthly household refresh failed for town ${townId}`, error);
          return Response.json({ townId, ok: false }, { status: 502, headers });
        }
      },
    },
  },
});
