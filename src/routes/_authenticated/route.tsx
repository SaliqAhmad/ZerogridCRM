import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { WorkspaceShell } from "@/components/app/workspace";
import { readWithDeadline } from "@/lib/read-deadline";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ abortController }) => {
    const { data, error } = await readWithDeadline(
      () => supabase.auth.getSession(),
      abortController.signal,
    );
    if (error && error.name !== "AuthSessionMissingError") throw error;
    if (!data.session?.user) throw redirect({ to: "/auth" });
    return { user: data.session.user };
  },
  component: () => (
    <WorkspaceShell>
      <Outlet />
    </WorkspaceShell>
  ),
});
