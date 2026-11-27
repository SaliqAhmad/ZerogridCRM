import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { authFlowForCallback } from "@/lib/auth-flow";

const url =
  (import.meta.env["VITE_SUPABASE_URL"] as string | undefined) ||
  "https://ecclynxvtsahjunozjxn.supabase.co";
const anonKey =
  (import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] as string | undefined) ??
  (import.meta.env["VITE_SUPABASE_ANON_KEY"] as string | undefined) ??
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVjY2x5bnh2dHNhaGp1bm96anhuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI3MzkzMTQsImV4cCI6MjEwODMxNTMxNH0.8SsjtvXnPkRJsjMIGf51II9R6s6MbDpWKaR3-0LhWE8";

if (!import.meta.env["VITE_SUPABASE_URL"]) {
  console.warn(
    "[Supabase] VITE_SUPABASE_URL is not set in environment. Using fallback project configuration.",
  );
}

export const supabase: SupabaseClient = createClient(url, anonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    flowType: authFlowForCallback(typeof window === "undefined" ? undefined : window.location.href),
  },
});
