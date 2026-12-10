import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { timedSupabaseFetch } from "@/lib/server-timing.server";

/** Service-role client. Server-only: bypasses RLS. Never import from client code. */
export function getSupabaseAdmin(): SupabaseClient {
  const url =
    process.env["SUPABASE_URL"] ||
    process.env["VITE_SUPABASE_URL"] ||
    "https://ecclynxvtsahjunozjxn.supabase.co";
  const serviceKey = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!url || !serviceKey) {
    throw new Error("Missing SUPABASE_SERVICE_ROLE_KEY server env var in Vercel project settings");
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: timedSupabaseFetch },
  });
}

/** Publishable-key client for public, RLS-respecting server reads. */
export function getSupabasePublic(): SupabaseClient {
  const url =
    process.env["SUPABASE_URL"] ||
    process.env["VITE_SUPABASE_URL"] ||
    "https://ecclynxvtsahjunozjxn.supabase.co";
  const key =
    process.env["SUPABASE_PUBLISHABLE_KEY"] ??
    process.env["SUPABASE_ANON_KEY"] ??
    process.env["VITE_SUPABASE_ANON_KEY"] ??
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVjY2x5bnh2dHNhaGp1bm96anhuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI3MzkzMTQsImV4cCI6MjEwODMxNTMxNH0.8SsjtvXnPkRJsjMIGf51II9R6s6MbDpWKaR3-0LhWE8";
  if (!url || !key)
    throw new Error("Missing SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY in environment");
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: timedSupabaseFetch },
  });
}
