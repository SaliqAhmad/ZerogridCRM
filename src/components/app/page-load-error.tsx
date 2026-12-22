import { useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { useEffect } from "react";
import { useStartup } from "./startup-context";
import { EntrySessionUnavailable } from "@/lib/entry-session";

const assetLoadError =
  /^(Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS)/i;

export function PageLoadError({
  error,
  reset,
  fullPage = false,
}: ErrorComponentProps & { fullPage?: boolean }) {
  console.error("CRM page error:", error);
  const router = useRouter();
  const { finish } = useStartup();
  useEffect(finish, [finish]);
  const errorMessage = error instanceof Error ? error.message : String(error ?? "");
  const isEnvError =
    errorMessage.includes("Supabase configuration") ||
    errorMessage.includes("VITE_SUPABASE") ||
    errorMessage.includes("SUPABASE_URL");

  function retry() {
    if (assetLoadError.test(errorMessage)) {
      // The browser and React cache failed imports for this document.
      window.location.reload();
      return;
    }
    void router.invalidate().then(reset, () => window.location.reload());
  }

  return (
    <div
      className={`flex items-center justify-center bg-background px-4 ${fullPage ? "min-h-screen" : "min-h-[50vh]"}`}
    >
      <div className="max-w-lg text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {isEnvError
            ? "The CRM couldn’t connect to its data service. Contact a workspace admin if this persists."
            : error instanceof EntrySessionUnavailable
              ? "The CRM couldn’t check your sign-in. Try again; you don’t need to sign out."
              : "Try loading this page again. If the problem continues, return to the dashboard."}
        </p>

        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            type="button"
            onClick={retry}
            className="inline-flex cursor-pointer items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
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
