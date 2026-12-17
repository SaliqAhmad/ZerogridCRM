import { createFileRoute, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { readWithDeadline } from "@/lib/read-deadline";

export const Route = createFileRoute("/")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "ZeroGrid CRM — Home Electrification Platform" },
      {
        name: "description",
        content:
          "Manage household outreach, leads and home electrification projects in ZeroGrid CRM.",
      },
      { property: "og:title", content: "ZeroGrid CRM — Home Electrification Platform" },
      {
        property: "og:description",
        content:
          "Manage household outreach, leads and home electrification projects in ZeroGrid CRM.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  beforeLoad: async ({ abortController }) => {
    const { data, error } = await readWithDeadline(
      () => supabase.auth.getSession(),
      abortController.signal,
    );
    if (error && error.name !== "AuthSessionMissingError") throw error;
    throw redirect({ to: data.session ? "/dashboard" : "/auth", replace: true });
  },
});
