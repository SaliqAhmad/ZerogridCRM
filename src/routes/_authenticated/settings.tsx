import { createFileRoute, Link } from "@tanstack/react-router";
import { Shield, History, Layers, Clock, Tag } from "lucide-react";
import { useWorkspace, PageHeader, EmptyState } from "@/components/app/workspace";
import { cn } from "@/lib/utils";
import { RolesManager } from "@/components/app/settings/roles-manager";
import { AuditLog } from "@/components/app/settings/audit-log";
import { WorkflowSettingsManager } from "@/components/app/settings/workflow-settings-manager";
import { SectionSelect } from "@/components/ui/section-select";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
} from "@/components/ui/select";

const sections = [
  { id: "stages", label: "Installation workflows", icon: Layers, group: "Pipeline" },
  { id: "statuses", label: "Lead statuses", icon: Tag, group: "Pipeline" },
  { id: "deadlines", label: "Deadlines & alerts", icon: Clock, group: "Pipeline" },
  { id: "roles", label: "Roles & permissions", icon: Shield, group: "Administration" },
  { id: "audit", label: "Audit log", icon: History, group: "Administration" },
] as const;

type Section = (typeof sections)[number]["id"];
export const Route = createFileRoute("/_authenticated/settings")({
  validateSearch: (search: Record<string, unknown>): { section?: Section } => {
    const section = sections.find((s) => s.id === search["section"]);
    return section ? { section: section.id } : {};
  },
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

  const search = Route.useSearch();
  const navigate = Route.useNavigate();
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

  const visible = sections.filter((s) =>
    s.id === "roles" ? canManageRoles : s.id === "audit" ? canViewAudit : isAdmin,
  );
  const selected = visible.find((s) => s.id === search.section) ?? visible[0];
  return (
    <>
      <div className="hidden sm:contents">
        <PageHeader title="Settings" description={activeOrg.name} />
      </div>
      <header className="border-b bg-card px-3 py-2.5 sm:hidden">
        <h1 className="text-xl font-semibold tracking-tight">Settings</h1>
        <p className="mt-0.5 text-xs [overflow-wrap:anywhere] text-muted-foreground">
          {activeOrg.name}
        </p>
      </header>
      {selected ? (
        <div className="mx-auto grid w-full max-w-[1440px] items-start gap-5 px-4 py-5 max-sm:gap-3 max-sm:px-3 max-sm:py-3 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-8 lg:px-8">
          <nav aria-label="Mobile settings" className="min-w-0 sm:hidden">
            <Select
              value={selected.id}
              onValueChange={(section) =>
                void navigate({ search: { section: section as Section } })
              }
            >
              <SelectTrigger
                aria-label="Settings sections"
                className="h-auto min-h-12 rounded-xl bg-card px-3 text-left shadow-none"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-soft text-foreground">
                    <selected.icon className="size-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <span className="block text-xs text-muted-foreground">Settings section</span>
                    <span className="block truncate text-sm font-semibold">{selected.label}</span>
                  </div>
                </div>
              </SelectTrigger>
              <SelectContent className="sm:hidden">
                {(["Pipeline", "Administration"] as const).map((group) => {
                  const items = visible.filter((item) => item.group === group);
                  return items.length ? (
                    <SelectGroup key={group}>
                      <SelectLabel className="px-2 text-xs text-muted-foreground">
                        {group}
                      </SelectLabel>
                      {items.map(({ id, label, icon: Icon }) => (
                        <SelectItem key={id} value={id} textValue={label} className="min-h-11">
                          <span className="flex items-center gap-2">
                            <Icon className="size-4 shrink-0" aria-hidden="true" />
                            {label}
                          </span>
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  ) : null;
                })}
              </SelectContent>
            </Select>
          </nav>
          <SectionSelect
            label="Settings sections"
            value={selected.id}
            onChange={(section) => void navigate({ search: { section: section as Section } })}
            className="hidden sm:block lg:hidden"
          >
            {visible.map(({ id, label }) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </SectionSelect>
          <nav
            aria-label="Settings sections"
            className="hidden gap-3 rounded-xl border bg-card p-3 lg:sticky lg:top-4 lg:grid"
          >
            {(["Pipeline", "Administration"] as const).map((group) => {
              const links = visible.filter((s) => s.group === group);
              return (
                links.length > 0 && (
                  <div key={group}>
                    <p className="px-2 pb-1 text-xs font-semibold text-muted-foreground">{group}</p>
                    <div className="flex flex-wrap gap-1 lg:flex-col">
                      {links.map(({ id, label, icon: Icon }) => (
                        <Link
                          key={id}
                          to="/settings"
                          search={{ section: id }}
                          aria-current={selected.id === id ? "page" : undefined}
                          className={cn(
                            "flex min-h-10 items-center gap-2 rounded-md px-2.5 text-sm hover:bg-muted",
                            selected.id === id && "bg-brand-soft font-semibold",
                          )}
                        >
                          <Icon className="size-4" aria-hidden="true" />
                          {label}
                        </Link>
                      ))}
                    </div>
                  </div>
                )
              );
            })}
          </nav>
          <div className="min-w-0">
            {isAdmin && (
              <div hidden={selected.group !== "Pipeline"}>
                <WorkflowSettingsManager
                  key={activeOrg.org_id}
                  orgId={activeOrg.org_id}
                  section={
                    selected.id === "statuses" || selected.id === "deadlines"
                      ? selected.id
                      : "stages"
                  }
                />
              </div>
            )}
            {selected.id === "roles" && (
              <RolesManager key={activeOrg.org_id} orgId={activeOrg.org_id} />
            )}
            {selected.id === "audit" && (
              <AuditLog key={activeOrg.org_id} orgId={activeOrg.org_id} />
            )}
          </div>
        </div>
      ) : (
        <div className="p-6">
          <EmptyState
            title="Workspace settings"
            description="Ask a workspace admin to change workflows or grant settings permissions."
          />
        </div>
      )}
    </>
  );
}
