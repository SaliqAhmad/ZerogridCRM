import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { supabase } from "@/integrations/supabase/client";
import { watchSessionChanges } from "@/lib/auth-session-events";
import { Toaster } from "@/components/ui/sonner";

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

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error("Root route error:", error);
  const router = useRouter();
  const errorMessage = error instanceof Error ? error.message : String(error ?? "");
  const isEnvError =
    errorMessage.includes("Supabase configuration") ||
    errorMessage.includes("VITE_SUPABASE") ||
    errorMessage.includes("SUPABASE_URL");

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-lg text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>

        {isEnvError && (
          <div className="mt-4 rounded-md border border-amber-500/30 bg-amber-500/10 p-4 text-left text-xs text-amber-900 dark:text-amber-200">
            <p className="font-semibold text-sm mb-1 text-amber-600 dark:text-amber-400">
              Missing Environment Variables
            </p>
            <p className="mb-2">
              The application requires Supabase environment variables to be configured in your
              Vercel Project Settings:
            </p>
            <code className="block rounded bg-background/80 p-2 font-mono text-[11px] leading-relaxed border border-border">
              VITE_SUPABASE_URL
              <br />
              VITE_SUPABASE_ANON_KEY
              <br />
              SUPABASE_URL
              <br />
              SUPABASE_SERVICE_ROLE_KEY
            </code>
          </div>
        )}

        {errorMessage && !isEnvError && (
          <details className="mt-4 text-left text-xs text-muted-foreground border border-border rounded-md p-3 bg-muted/40">
            <summary className="cursor-pointer font-medium text-foreground">Error details</summary>
            <pre className="mt-2 whitespace-pre-wrap font-mono text-[11px] overflow-auto max-h-36">
              {errorMessage}
            </pre>
          </details>
        )}

        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 cursor-pointer"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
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
  errorComponent: ErrorComponent,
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
    const { data } = supabase.auth.onAuthStateChange(
      watchSessionChanges((event) => {
        router.invalidate();
        if (event !== "SIGNED_OUT") queryClient.invalidateQueries();
      }),
    );
    return () => data.subscription.unsubscribe();
  }, [router, queryClient]);

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <Outlet />
      <Toaster richColors position="top-right" />
    </QueryClientProvider>
  );
}
