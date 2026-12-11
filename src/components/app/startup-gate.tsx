import { useRouterState } from "@tanstack/react-router";
import { useMemo, useState, type ReactNode } from "react";
import { StartupContext } from "./startup-context";

export function StartupGate({ children }: { children: ReactNode }) {
  const [opening, setOpening] = useState(true);
  const retryUrl = useRouterState({
    select: (state) => state.location.pathname + state.location.searchStr,
  });
  const isEntryRoute = useRouterState({
    select: (state) => {
      const pathname = state.location.pathname.replace(/\/+$/, "");
      return (
        pathname === "" ||
        pathname === "/auth" ||
        pathname === "/dashboard" ||
        state.matches.some((match) => match.routeId === "/_authenticated")
      );
    },
  });
  const show = opening && isEntryRoute;
  const startup = useMemo(
    () => ({
      start: () => setOpening(true),
      finish: () => setOpening(false),
    }),
    [],
  );

  return (
    <StartupContext.Provider value={startup}>
      {show && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-brand-forest-foreground px-6 py-8 text-brand-forest">
          <div className="grid max-w-xs place-items-center text-center">
            <div
              role="status"
              className="zg-startup-status col-start-1 row-start-1 flex items-center gap-3 text-sm font-medium"
            >
              <span aria-hidden="true" className="zg-startup-spinner size-5 shrink-0" />
              Opening workspace…
            </div>
            <div className="zg-startup-recovery invisible col-start-1 row-start-1 space-y-3">
              <p role="status" className="text-sm text-[#5a6e60]">
                Your workspace is taking longer than expected.
              </p>
              <a
                href={retryUrl}
                className="inline-flex min-h-11 items-center rounded-md border border-current px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-4"
              >
                Reload page
              </a>
            </div>
            <noscript>
              <p className="mt-3 text-sm">Enable JavaScript and reload to open ZeroGrid.</p>
            </noscript>
          </div>
        </div>
      )}
      <div className="contents" inert={show}>
        {children}
      </div>
    </StartupContext.Provider>
  );
}
