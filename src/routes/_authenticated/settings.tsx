import { createFileRoute } from "@tanstack/react-router";
import { Shield, History, Sliders } from "lucide-react";
import { useWorkspace, PageHeader, EmptyState } from "@/components/app/workspace";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { RolesManager } from "@/components/app/settings/roles-manager";
import { AuditLog } from "@/components/app/settings/audit-log";
import { WorkflowSettingsManager } from "@/components/app/settings/workflow-settings-manager";

export const Route = createFileRoute("/_authenticated/settings")({
  head: () => ({
    meta: [
      { title: "Settings — ZeroGrid CRM" },
      { name: "description", content: "Roles, permissions, workflow settings, and audit logs." },
      { property: "og:title", content: "Settings — ZeroGrid CRM" },
      {
        property: "og:description",
        content: "Roles, permissions, workflow settings, and audit logs.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: SettingsPage,
});

function SettingsPage() {
  const { activeOrg, isAdmin, hasPermission } = useWorkspace();

  const canViewSettings = isAdmin || hasPermission("settings.view");
  const canManageRoles = isAdmin || hasPermission("settings.manage_roles");
  const canViewAudit = isAdmin || hasPermission("settings.manage_audit");

  if (!canViewSettings) {
    return (
      <>
        <PageHeader title="Settings" />
        <div className="p-8">
          <EmptyState
            title="Access Restricted"
            description="Ask an organization admin to access settings and role management."
          />
        </div>
      </>
    );
  }

  const defaultTab = isAdmin ? "workflow" : canManageRoles ? "roles" : "workflow";

  return (
    <>
      <PageHeader
        title="Settings"
        description={`Manage workflow stage timings, access control, and security for ${activeOrg.name}`}
      />
      <div className="max-w-6xl p-4 md:p-8 space-y-6">
        <Tabs defaultValue={defaultTab} className="space-y-6">
          <TabsList className="bg-muted p-1">
            <TabsTrigger value="workflow" className="gap-2">
              <Sliders className="h-4 w-4" />
              Workflow & Stage Deadlines
            </TabsTrigger>
            {canManageRoles ? (
              <TabsTrigger value="roles" className="gap-2">
                <Shield className="h-4 w-4" />
                Roles & Permissions
              </TabsTrigger>
            ) : null}
            {canViewAudit ? (
              <TabsTrigger value="audit" className="gap-2">
                <History className="h-4 w-4" />
                Audit Log
              </TabsTrigger>
            ) : null}
          </TabsList>

          <TabsContent value="workflow" className="space-y-6">
            {isAdmin ? (
              <WorkflowSettingsManager key={activeOrg.org_id} orgId={activeOrg.org_id} />
            ) : (
              <EmptyState
                title="Workflow settings"
                description="An admin can manage installation workflow stages."
              />
            )}
          </TabsContent>

          {canManageRoles ? (
            <TabsContent value="roles" className="space-y-6">
              <RolesManager orgId={activeOrg.org_id} />
            </TabsContent>
          ) : null}

          {canViewAudit ? (
            <TabsContent value="audit" className="space-y-6">
              <AuditLog orgId={activeOrg.org_id} />
            </TabsContent>
          ) : null}
        </Tabs>
      </div>
    </>
  );
}
