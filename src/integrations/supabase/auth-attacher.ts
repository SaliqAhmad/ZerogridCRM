import { createMiddleware } from "@tanstack/react-start";
import { supabase } from "./client";

/** Attaches the current Supabase access token to every server-function call. */
export const attachSupabaseAuth = createMiddleware({ type: "function" }).client(
  async ({ next }) => {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    return next(token ? { headers: { Authorization: `Bearer ${token}` } } : {});
  },
);
