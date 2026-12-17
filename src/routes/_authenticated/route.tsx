import { readStoredOrgId } from "@/lib/active-org";
import { warmMapModules } from "@/components/app/property-explorer/map-modules";
import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { WorkspaceShell } from "@/components/app/workspace";
import { readWithDeadline } from "@/lib/read-deadline";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ abortController, location, context, preload }) => {
    const openingMap =
      location.pathname === "/inbox" &&
      new URLSearchParams(location.searchStr).get("view") === "properties";
    if (openingMap) warmMapModules();
    const { data, error } = await readWithDeadline(
      () => supabase.auth.getSession(),
      abortController.signal,
    );
    if (error && error.name !== "AuthSessionMissingError") throw error;
    if (!data.session?.user) throw redirect({ to: "/auth" });
    const userId = data.session.user.id;
    const orgId = openingMap && !preload ? readStoredOrgId() : null;
    if (orgId) {
      // A stored workspace is a hint only. Both reads verify the current user's access.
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
          void client.prefetchQuery(
            map.startupParcelOptions(
              api.getNearbyParcels,
              orgId,
              start.townId,
              map.initialParcelBounds(start.focus),
              userId,
              client,
            ),
          );
        })
        .catch(() => {});
    }
    return { user: data.session.user };
  },
  component: () => (
    <WorkspaceShell>
      <Outlet />
    </WorkspaceShell>
  ),
});
