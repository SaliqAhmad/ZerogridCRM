import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { supabase } from "@/integrations/supabase/client";
import { watchSessionChanges } from "@/lib/auth-session-events";
import { isProfileQuery } from "@/lib/profile";
import { Toaster } from "@/components/ui/sonner";
import { PageLoadError } from "@/components/app/page-load-error";
import { StartupGate } from "@/components/app/startup-gate";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "ZeroGrid CRM — Home Electrification Platform" },
      {
        name: "description",
        content:
          "Operations dashboard and workflow pipeline for clean energy and whole-home electrification.",
      },
      { name: "author", content: "ZeroGrid" },
      { property: "og:title", content: "ZeroGrid CRM" },
      {
        property: "og:description",
        content:
          "Operations dashboard and workflow pipeline for clean energy and whole-home electrification.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex, nofollow, noarchive, nosnippet" },
      { name: "googlebot", content: "noindex, nofollow" },
    ],

    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      {
        rel: "preconnect",
        href: "https://fonts.gstatic.com",
        crossOrigin: "anonymous",
      },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@400;500;600;700&display=swap",
      },
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/favicon.png", type: "image/png" },
      { rel: "apple-touch-icon", href: "/favicon.png" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: (props) => <PageLoadError {...props} fullPage />,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const router = useRouter();

  useEffect(() => {
    let update: ReturnType<typeof setTimeout> | undefined;
    const { data } = supabase.auth.onAuthStateChange(
      watchSessionChanges((event, changedIdentity) => {
        clearTimeout(update);
        if (changedIdentity || event === "SIGNED_OUT") queryClient.clear();
        update = setTimeout(() => {
          void router.invalidate();
          if (event === "USER_UPDATED")
            void queryClient.invalidateQueries({ predicate: isProfileQuery });
        }, 0);
      }),
    );
    return () => {
      clearTimeout(update);
      data.subscription.unsubscribe();
    };
  }, [router, queryClient]);

  return (
    <QueryClientProvider client={queryClient}>
      <StartupGate>
        <Outlet />
      </StartupGate>
      <Toaster richColors position="top-right" />
    </QueryClientProvider>
  );
}
