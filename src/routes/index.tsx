import { createFileRoute, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { readWithDeadline } from "@/lib/read-deadline";

export const Route = createFileRoute("/")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Servn — CRM for home service companies" },
      {
        name: "description",
        content:
          "Servn is a multi-tenant CRM for solar, HVAC and roofing companies: capture leads, track pipeline, close deals.",
      },
      { property: "og:title", content: "Servn — CRM for home service companies" },
      {
        property: "og:description",
        content: "Capture leads, track pipeline and close deals for solar, HVAC and roofing teams.",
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
