import { createServerFn } from "@tanstack/react-start";
import { getAppUrl } from "./app-url.server";

/** Public configuration only; email delivery and throttling remain with Supabase. */
export const getPasswordResetRedirect = createServerFn({ method: "GET" }).handler(() =>
  getAppUrl("/auth/reset-password"),
);
