import { readStoredOrgId } from "@/lib/active-org";
import { warmMapModules } from "@/components/app/property-explorer/map-modules";
import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { WorkspaceShell } from "@/components/app/workspace";
import { readEntrySession } from "@/lib/entry-session";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ abortController, location, context, preload }) => {
    const inbox = location.pathname === "/inbox" && !preload;
    const params = new URLSearchParams(location.searchStr);
    const openingMap = inbox && params.get("view") === "properties";
    const openingList = inbox && params.size === 1 && params.get("view") === "assigned";
    if (openingMap) warmMapModules();
    const session = await readEntrySession(
      () => supabase.auth.getSession(),
      abortController.signal,
    );
    if (!session?.user) throw redirect({ to: "/auth", replace: true });
    const userId = session.user.id;
    const orgId = openingMap || openingList ? readStoredOrgId() : null;
    // Overlap the default page with session-summary. The server checks membership
    // and assignment scope independently. Never block navigation on this hint.
    if (orgId && openingList) {
      void import("@/lib/household-list-query")
        .then(({ householdListOptions }) => {
          if (abortController.signal.aborted || orgId !== readStoredOrgId()) return;
          return context.queryClient.prefetchQuery(householdListOptions(orgId, userId));
        })
        .catch(() => {});
    }
    if (orgId && openingMap) {
      // A stored workspace is a hint only. The boundary read verifies the current user's access.
      void Promise.all([
        import("@/components/app/property-explorer/startup"),
        import("@/lib/parcels.functions"),
      ])
        .then(([map, api]) => {
          if (abortController.signal.aborted || orgId !== readStoredOrgId()) return;
          const start = map.explorerStart(orgId, userId);
          const client = context.queryClient;
          void client.prefetchQuery(
            map.startupMunicipalityOptions(api.getParcelMunicipalities, orgId, start.townId),
          );
        })
        .catch(() => {});
    }
    return { user: session.user };
  },
  component: () => (
    <WorkspaceShell>
      <Outlet />
    </WorkspaceShell>
  ),
});
