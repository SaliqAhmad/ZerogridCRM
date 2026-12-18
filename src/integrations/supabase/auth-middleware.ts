import { AUTH_UNAVAILABLE } from "@/lib/auth-availability";
import { createMiddleware } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { timedSupabaseFetch } from "@/lib/server-timing.server";

/**
 * Validates the request's bearer token and exposes a Supabase client that acts
 * as the signed-in user (RLS applies).
 */
export const requireSupabaseAuth = createMiddleware({ type: "function" }).server(
  async ({ next }) => {
    const authHeader = getRequestHeader("authorization") ?? "";
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!token) {
      console.warn("CRM authentication rejected", "missing_bearer");
      throw new Response("Unauthorized", { status: 401 });
    }

    const url = process.env["SUPABASE_URL"];
    const key = process.env["SUPABASE_PUBLISHABLE_KEY"] ?? process.env["SUPABASE_ANON_KEY"] ?? "";
    if (!url || !key) throw new Error("Missing SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY");

    const supabase: SupabaseClient = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` }, fetch: timedSupabaseFetch },
    });

    const { data, error } = await supabase.auth.getUser();
    if (error && (!error.status || error.status === 429 || error.status >= 500))
      throw new Error(AUTH_UNAVAILABLE);
    if (error || !data.user) {
      console.warn("CRM authentication rejected", "user_validation", error?.status ?? 0);
      throw new Response("Unauthorized", { status: 401 });
    }

    return next({ context: { supabase, userId: data.user.id, email: data.user.email ?? "" } });
  },
);
