import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";

import { supabase } from "@/integrations/supabase/client";
import { ServnLogo } from "@/components/app/logo";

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
  component: Index,
});

function Index() {
  const navigate = useNavigate();

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      navigate({ to: data.session ? "/dashboard" : "/auth", replace: true });
    });
  }, [navigate]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-muted">
      <div className="text-center">
        <ServnLogo className="justify-center" />
        <p
          role="status"
          className="mt-4 flex items-center justify-center gap-2 text-sm text-muted-foreground"
        >
          <LoadingSpinner /> Loading your workspace…
        </p>
      </div>
    </div>
  );
}
