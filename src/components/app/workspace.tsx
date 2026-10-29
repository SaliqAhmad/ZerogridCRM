import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Building2,
  Contact,
  FileText,
  Inbox,
  KeyRound,
  LayoutDashboard,
  ListChecks,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  Users,
  Users2,
} from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { getSessionSummary, type Membership, type SessionSummary } from "@/lib/orgs.functions";
import { getInboxCount } from "@/lib/leads.functions";
import { readStoredOrgId, storeOrgId } from "@/lib/active-org";
import { getThemeInlineStyles, resolveOrgTheme } from "@/lib/theme";
import { ServnLogo } from "@/components/app/logo";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { ALL_PERMISSIONS, type PermissionKey } from "@/lib/permissions";

type WorkspaceValue = {
  session: SessionSummary;
  activeOrg: Membership;
  setActiveOrg: (orgId: string) => void;
  isAdmin: boolean;
  hasPermission: (key: PermissionKey) => boolean;
  permissions: PermissionKey[];
};

const WorkspaceContext = createContext<WorkspaceValue | null>(null);

// eslint-disable-next-line react-refresh/only-export-components
export function useWorkspace(): WorkspaceValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error("useWorkspace must be used inside the workspace shell");
  return ctx;
}

type NavItem = {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  showBadge?: boolean;
  permission?: PermissionKey;
  adminOnly?: boolean;
};

const NAV: NavItem[] = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/inbox", label: "Pre-Leads", icon: Inbox, showBadge: true, permission: "inbox.view" },
  { to: "/leads", label: "Leads", icon: Contact, permission: "leads.view" },
  { to: "/proposals", label: "Proposals", icon: FileText, permission: "proposals.view" },
  { to: "/tasks", label: "Tasks", icon: ListChecks },
  { to: "/customers", label: "Customers", icon: Users2 },
  { to: "/team", label: "Team", icon: Users, permission: "team.view" },
  { to: "/api-keys", label: "API Keys", icon: KeyRound, permission: "api_keys.manage" },
  { to: "/settings", label: "Settings", icon: Settings, permission: "settings.view" },
];

export function WorkspaceShell({ children }: { children: ReactNode }) {
  const fetchSession = useServerFn(getSessionSummary);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  const {
    data: session,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ["session-summary"],
    // During sign-out the request can come back without account data (e.g. an
    // unauthorized reply). Treat anything without a memberships list as "no session"
    // so the shell shows its loading state instead of crashing.
    queryFn: async () => {
      const result = (await fetchSession()) as Partial<
        Awaited<ReturnType<typeof fetchSession>>
      > | null;
      if (!result || !Array.isArray(result.memberships)) return null;
      return result as Awaited<ReturnType<typeof fetchSession>>;
    },
    staleTime: 5 * 60_000,
    gcTime: 15 * 60_000,
    retry: 1,
  });

  const [activeOrgId, setActiveOrgId] = useState<string | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  useEffect(() => {
    if (!session) return;
    const stored = readStoredOrgId();
    const valid = session.memberships.find((m) => m.org_id === stored);
    const fallback = session.memberships[0];
    const next = valid?.org_id ?? fallback?.org_id ?? null;
    setActiveOrgId(next);
    if (next) storeOrgId(next);
  }, [session]);

  async function signOut() {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  const activeOrg = useMemo(
    () => session?.memberships?.find((m) => m.org_id === activeOrgId) ?? null,
    [session, activeOrgId],
  );

  const effectiveTheme = useMemo(
    () => resolveOrgTheme(activeOrg?.theme, activeOrg?.slug),
    [activeOrg?.theme, activeOrg?.slug],
  );

  const fetchInboxCount = useServerFn(getInboxCount);
  const { data: inboxCountData } = useQuery({
    queryKey: ["inbox-count", activeOrg?.org_id],
    queryFn: () =>
      activeOrg ? fetchInboxCount({ data: { orgId: activeOrg.org_id } }) : { count: 0 },
    enabled: !!activeOrg?.org_id,
    staleTime: 30_000,
  });
  const inboxCount = inboxCountData?.count ?? 0;

  useEffect(() => {
    if (!activeOrg) return;
    const originalTitle = document.title;

    // Dynamic favicon - ensure all link tags are updated
    const faviconHref = effectiveTheme.favicon_url ?? "/favicon.png";
    const icons = document.querySelectorAll<HTMLLinkElement>("link[rel*='icon']");
    if (icons.length > 0) {
      icons.forEach((ic) => (ic.href = faviconHref));
    } else {
      const icon = document.createElement("link");
      icon.rel = "icon";
      icon.href = faviconHref;
      document.head.appendChild(icon);
    }

    // Dynamic document title
    const activeNav = NAV.find(
      (item) => pathname === item.to || pathname.startsWith(`${item.to}/`),
    );
    const prefix = activeNav ? `${activeNav.label} — ` : "";
    document.title = `${prefix}${activeOrg.name}`;

    return () => {
      document.title = originalTitle;
    };
  }, [activeOrg, effectiveTheme, pathname]);

  if (isError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-4">
        <div className="max-w-md text-center space-y-4">
          <h1 className="text-xl font-semibold">Unable to load workspace</h1>
          <p className="text-sm text-muted-foreground">
            {error?.message || "There was a problem loading your session. Please try again."}
          </p>
          <div className="flex justify-center gap-2">
            <Button variant="default" onClick={() => refetch()}>
              Retry
            </Button>
            <Button variant="outline" onClick={signOut}>
              Sign out
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (isLoading || !session) {
    return (
      <div className="flex min-h-screen bg-background">
        <div className="hidden w-64 border-r border-sidebar-border bg-sidebar md:block" />
        <div className="flex flex-1 items-center justify-center p-8">
          <CircularLoader size="lg" message="Loading workspace..." />
        </div>
      </div>
    );
  }

  if (session.memberships.length === 0) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-4">
        <div className="max-w-md text-center">
          <ServnLogo className="mb-6 justify-center" />
          <h1 className="text-xl font-semibold">No workspace assigned</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Your account isn&apos;t a member of any organization. Contact your administrator to be
            added to a workspace.
          </p>
          <div className="mt-6 flex justify-center gap-2">
            <Button variant="outline" onClick={signOut}>
              Sign out
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (!activeOrg) return null;

  const isAdmin = activeOrg.role === "admin" || activeOrg.custom_role === "admin";
  const permissions = activeOrg.permissions ?? (isAdmin ? ALL_PERMISSIONS : []);
  const checkPermission = (key: PermissionKey) => isAdmin || permissions.includes(key);

  return (
    <WorkspaceContext.Provider
      value={{
        session,
        activeOrg,
        isAdmin,
        hasPermission: checkPermission,
        permissions,
        setActiveOrg: (orgId: string) => {
          setActiveOrgId(orgId);
          storeOrgId(orgId);
          queryClient.invalidateQueries();
        },
      }}
    >
      <div
        className="workspace-light flex h-dvh overflow-hidden bg-background text-foreground"
        style={getThemeInlineStyles(effectiveTheme)}
      >
        <aside
          aria-label="Workspace navigation"
          className={cn(
            "flex h-full shrink-0 flex-col overflow-y-auto border-r border-sidebar-border bg-sidebar transition-[width] duration-200 motion-reduce:transition-none",
            sidebarCollapsed ? "w-16" : "w-16 md:w-60",
          )}
        >
          {/* Static organization header */}
          <div
            className={cn(
              "flex h-20 items-center px-4",
              sidebarCollapsed ? "justify-center px-2" : "justify-start",
            )}
          >
            <div
              className={cn(
                "flex min-w-0 items-center gap-3",
                sidebarCollapsed && "justify-center",
              )}
            >
              <OrgLogo
                key={activeOrg.logo_url ?? activeOrg.org_id}
                url={activeOrg.logo_url}
                name={activeOrg.name}
                className="h-8 w-8"
              />
              <div
                className={cn("min-w-0 flex-1", sidebarCollapsed ? "hidden" : "hidden md:block")}
              >
                <span className="block truncate font-medium text-sidebar-foreground">
                  {activeOrg.name}
                </span>
                <span className="block text-xs font-normal text-muted-foreground capitalize">
                  {activeOrg.role_name ?? (activeOrg.role === "admin" ? "Admin" : "Sales")}
                </span>
              </div>
            </div>
          </div>

          <nav className={cn("flex-1 space-y-1 px-2", !sidebarCollapsed && "md:px-3")}>
            <p
              className={cn(
                "px-3 pb-2 text-[11px] font-medium uppercase text-muted-foreground",
                sidebarCollapsed ? "hidden" : "hidden md:block",
              )}
            >
              Workspace
            </p>
            {NAV.filter((item) => {
              if (item.adminOnly && !isAdmin) return false;
              if (item.permission && !checkPermission(item.permission)) return false;
              return true;
            }).map((item) => {
              const Icon = item.icon;
              const active = pathname === item.to || pathname.startsWith(`${item.to}/`);
              const badgeCount = "showBadge" in item && item.showBadge ? inboxCount : 0;
              return (
                <Link
                  to={item.to}
                  key={item.to}
                  aria-current={active ? "page" : undefined}
                  aria-label={item.label}
                  title={item.label}
                  className={cn(
                    "flex h-10 w-full items-center justify-center gap-3 rounded-md px-3 text-sm font-medium transition-colors cursor-pointer",
                    !sidebarCollapsed && "md:justify-start",
                    active
                      ? "bg-sidebar-primary text-sidebar-primary-foreground font-semibold shadow-xs"
                      : "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-foreground",
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className={sidebarCollapsed ? "hidden" : "hidden md:inline"}>
                    {item.label}
                  </span>
                  {badgeCount > 0 && !sidebarCollapsed && (
                    <span className="ml-auto hidden md:inline-flex items-center justify-center rounded-full bg-[#c6f279] px-2 py-0.5 text-[10px] font-bold text-[#0c2417] shadow-xs">
                      {badgeCount}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>

          {activeOrg.theme?.powered_by_servn ? (
            <div
              className={cn(
                "flex items-center justify-center gap-1.5 border-t border-sidebar-border/60 px-4 py-2.5 text-[11px] text-muted-foreground md:justify-start",
                sidebarCollapsed && "hidden",
              )}
            >
              <span>Powered by</span>
              <span className="font-semibold text-sidebar-foreground">servn</span>
            </div>
          ) : null}

          <div className="border-t border-sidebar-border p-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label="Account menu"
                  title={session.fullName}
                  className={cn(
                    "flex h-auto w-full items-center justify-center gap-3 rounded-md px-2 py-2.5 text-left text-sidebar-foreground transition-colors cursor-pointer hover:bg-sidebar-accent hover:text-sidebar-foreground",
                    !sidebarCollapsed && "md:justify-start md:px-3",
                  )}
                >
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-soft text-xs font-semibold uppercase text-primary">
                    {session.fullName.slice(0, 2)}
                  </span>
                  <span
                    className={cn(
                      "min-w-0 flex-1",
                      sidebarCollapsed ? "hidden" : "hidden md:block",
                    )}
                  >
                    <span className="block truncate font-medium">{session.fullName}</span>
                    <span className="block truncate text-xs font-normal capitalize text-muted-foreground">
                      {activeOrg.role_name ?? activeOrg.role}
                    </span>
                  </span>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-56">
                <DropdownMenuLabel className="truncate">{session.email}</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={signOut}>
                  <LogOut className="mr-2 h-4 w-4" />
                  Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </aside>

        <main className="min-w-0 flex-1 overflow-y-auto">
          <header className="flex h-16 items-center justify-between gap-3 border-b border-border bg-card px-4 md:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setSidebarCollapsed((value) => !value)}
                aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
                title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              >
                {sidebarCollapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
              </Button>
              <span className="hidden text-sm text-muted-foreground sm:inline">Workspace</span>
              <span className="hidden text-muted-foreground sm:inline">/</span>
              <span className="truncate text-sm font-medium">
                {NAV.find((item) => pathname === item.to || pathname.startsWith(`${item.to}/`))
                  ?.label ?? "Workspace"}
              </span>
            </div>
            <Button
              asChild
              variant="outline"
              size="sm"
              className="text-muted-foreground shadow-none"
            >
              <Link to="/leads" aria-label="Search leads">
                <Search />
                <span className="hidden sm:inline">Search leads</span>
              </Link>
            </Button>
          </header>
          {children}
        </main>
      </div>
    </WorkspaceContext.Provider>
  );
}

export function PageHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border bg-card px-4 py-6 md:px-8">
      <div className="min-w-0">
        <h1 className="break-words font-display text-3xl">{title}</h1>
        {description ? <p className="mt-1 text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="rounded-lg border border-dashed border-border bg-card px-6 py-16 text-center">
      <h3 className="text-base font-semibold">{title}</h3>
      <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">{description}</p>
      {action ? <div className="mt-6 flex justify-center">{action}</div> : null}
    </div>
  );
}

export function CircularLoader({
  message,
  className,
  size = "default",
}: {
  message?: string;
  className?: string;
  size?: "sm" | "default" | "lg";
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "flex flex-col items-center justify-center text-muted-foreground",
        size === "sm" ? "py-6" : size === "lg" ? "py-20" : "py-12",
        className,
      )}
    >
      <div className="relative flex items-center justify-center">
        <div
          className={cn(
            "rounded-full border-2 border-muted border-t-primary animate-spin",
            size === "sm" && "h-5 w-5 border-2",
            size === "default" && "h-8 w-8 border-[2.5px]",
            size === "lg" && "h-10 w-10 border-3",
          )}
        />
      </div>
      {message ? (
        <p className="mt-3 text-xs md:text-sm font-medium text-muted-foreground animate-pulse">
          {message}
        </p>
      ) : null}
    </div>
  );
}

export function ListSkeleton({
  rows = 5,
  message = "Loading records...",
  mode = "circular",
}: {
  rows?: number;
  message?: string;
  mode?: "circular" | "skeleton";
}) {
  if (mode === "skeleton") {
    return (
      <div className="space-y-2">
        {Array.from({ length: rows }).map((_, i) => (
          <Skeleton key={i} className="h-14 w-full" />
        ))}
      </div>
    );
  }

  return <CircularLoader message={message} />;
}

/** Organization logo from storage, falling back to the default Servn logo or building icon. */
export function OrgLogo({
  url,
  name,
  className,
}: {
  url: string | null;
  name: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const [fallbackFailed, setFallbackFailed] = useState(false);

  if (url && !failed) {
    return (
      <img
        src={url}
        alt={`${name} logo`}
        onError={() => setFailed(true)}
        className={cn("shrink-0 rounded bg-transparent object-contain p-0.5", className)}
      />
    );
  }

  if (!fallbackFailed && servnLogo?.url) {
    return (
      <img
        src={servnLogo.url}
        alt="Servn logo"
        onError={() => setFallbackFailed(true)}
        className={cn("shrink-0 rounded bg-transparent object-contain p-0.5", className)}
      />
    );
  }

  return (
    <span
      className={cn(
        "grid shrink-0 place-items-center rounded bg-sidebar-accent/50 text-sidebar-foreground",
        className,
      )}
    >
      <Building2 className="h-4 w-4 text-sidebar-foreground" />
    </span>
  );
}
