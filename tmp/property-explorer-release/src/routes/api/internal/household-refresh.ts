import { timingSafeEqual } from "node:crypto";
import { createFileRoute } from "@tanstack/react-router";
import { refreshWeeklyHouseholds } from "@/lib/weekly-household-refresh.server";

export const Route = createFileRoute("/api/internal/household-refresh")({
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
          const result = await refreshWeeklyHouseholds();
          return Response.json(result, { status: result.ok ? 200 : 502, headers });
        } catch (error) {
          console.error("Weekly household refresh failed", error);
          return Response.json({ ok: false }, { status: 502, headers });
        }
      },
    },
  },
});
