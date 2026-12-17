import { SalesLocation } from "./sales-location";
import { VisitSync } from "./visit-sync";
import { MobileFormDragContext } from "@/components/ui/mobile-form-drag";
import { SupportChat } from "./support-chat";
import {
  createContext,
  useContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Menu, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { getSessionSummary, type Membership, type SessionSummary } from "@/lib/orgs.functions";
import { useInboxCount } from "./use-inbox-count";
import { getMyTaskCount } from "@/lib/tasks.functions";
import { readStoredOrgId, storeOrgId } from "@/lib/active-org";
import { getThemeInlineStyles, resolveOrgTheme } from "@/lib/theme";
import { ZeroGridLogo } from "@/components/app/logo";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetTitle,
  SheetDescription,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { type PermissionKey } from "@/lib/permissions";
import { isProfileQuery } from "@/lib/profile";
import { ReadTimeoutError, readWithDeadline } from "@/lib/read-deadline";
import { WorkspaceSearch } from "./workspace-search";
import { WorkspaceNotifications } from "./workspace-notifications";
import { NAV } from "./workspace-navigation-items";
import { WorkspaceNavigation } from "./workspace-navigation";
import { useStartup } from "./startup-context";

type WorkspaceValue = {
  session: SessionSummary;
  activeOrg: Membership;
  setActiveOrg: (orgId: string) => void;
  isAdmin: boolean;
  hasPermission: (key: PermissionKey) => boolean;
  permissions: PermissionKey[];
};

const WorkspaceContext = createContext<WorkspaceValue | null>(null);
const EMPTY_PERMISSIONS: PermissionKey[] = [];

// eslint-disable-next-line react-refresh/only-export-components
export function useWorkspace(): WorkspaceValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error("useWorkspace must be used inside the workspace shell");
  return ctx;
}

export function WorkspaceShell({ children }: { children: ReactNode }) {
  const fetchSession = useServerFn(getSessionSummary);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { finish } = useStartup();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const changingPage = useRouterState({
    select: (s) => s.isLoading && s.resolvedLocation?.pathname !== s.location.pathname,
  });
  const [showPageLoading, setShowPageLoading] = useState(false);
  useEffect(() => {
    if (!changingPage) return;
    const timer = window.setTimeout(() => setShowPageLoading(true), 160);
    return () => {
      window.clearTimeout(timer);
      setShowPageLoading(false);
    };
  }, [changingPage]);

  const {
    data: session,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ["session-summary"],
    queryFn: ({ signal }) =>
      readWithDeadline(async (requestSignal) => {
        const load = () => fetchSession({ signal: requestSignal });
        let result;
        try {
          result = await load();
        } catch (error) {
          const unauthorized =
            (error instanceof Response && error.status === 401) ||
            (error instanceof Error && error.message === "Unauthorized");
          if (!unauthorized) throw error;
          requestSignal.throwIfAborted();
          const { data, error: refreshError } = await supabase.auth.refreshSession();
          requestSignal.throwIfAborted();
          if (refreshError || !data.session) {
            throw new Error("Your workspace session may have expired. Please sign in again.");
          }
          result = await load();
        }
        if (!result || !Array.isArray(result.memberships))
          throw new Error("The server returned an invalid workspace session. Try again.");
        return result;
      }, signal),
    staleTime: 30_000,
    refetchInterval: 30_000,
    gcTime: 15 * 60_000,
    // Query keeps the current page mounted during retries. Never retry an initial
    // load, a rejected session, or a refresh after the auth cache was cleared.
    retry: (failures, cause) =>
      failures < 2 &&
      queryClient.getQueryState(["session-summary"])?.status === "success" &&
      (cause instanceof ReadTimeoutError ||
        (cause instanceof TypeError &&
          /^(failed to fetch|load failed|network request failed|networkerror when attempting to fetch resource\.?)$/i.test(
            cause.message,
          ))),
    retryDelay: (attempt) => 1000 * 2 ** attempt,
    networkMode: "always",
  });

  const accessSignature = session
    ? JSON.stringify([
        session.userId,
        session.memberships.map((m) => [m.org_id, m.role, m.custom_role, m.permissions]),
      ])
    : "";
  const previousAccess = useRef(accessSignature);
  useEffect(() => {
    if (previousAccess.current && previousAccess.current !== accessSignature) {
      void queryClient.cancelQueries({ predicate: (q) => q.queryKey[0] !== "session-summary" });
      queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== "session-summary" });
    }
    previousAccess.current = accessSignature;
  }, [accessSignature, queryClient]);
  const signedInUserId = session?.userId;
  useEffect(() => {
    if (!signedInUserId) return;
    let subscribed = false;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    function refreshProfiles() {
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        void queryClient.invalidateQueries({ predicate: isProfileQuery });
      }, 150);
    }
    const channel = supabase
      .channel("workspace-profiles:" + signedInUserId)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "profiles" },
        refreshProfiles,
      )
      .subscribe((status) => {
        if (status !== "SUBSCRIBED") return;
        if (subscribed) refreshProfiles();
        subscribed = true;
      });
    return () => {
      clearTimeout(refreshTimer);
      void supabase.removeChannel(channel);
    };
  }, [queryClient, signedInUserId]);

  const [activeOrgId, setActiveOrgId] = useState<string | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [supportPanelHost, setSupportPanelHost] = useState<HTMLDivElement | null>(null);
  const shellRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMobileNavOpen(false);
  }, [pathname, activeOrgId]);

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 768px)");
    const closeOnDesktop = () => {
      if (desktop.matches) setMobileNavOpen(false);
    };
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);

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

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const shell = shellRef.current;
    const resize = () => {
      if (viewport.scale === 1 && window.innerWidth < 768)
        shell?.style.setProperty("--workspace-height", `${viewport.height}px`);
      else shell?.style.removeProperty("--workspace-height");
    };
    resize();
    viewport.addEventListener("resize", resize);
    window.addEventListener("resize", resize);
    return () => {
      viewport.removeEventListener("resize", resize);
      window.removeEventListener("resize", resize);
      shell?.style.removeProperty("--workspace-height");
    };
  }, [activeOrg?.org_id]);

  const { data: inboxCountData } = useInboxCount(
    activeOrg?.org_id,
    Boolean(activeOrg?.permissions?.includes("inbox.view")),
  );
  const inboxCount = inboxCountData?.count ?? 0;
  const fetchTaskCount = useServerFn(getMyTaskCount);
  const { data: taskCountData } = useQuery({
    queryKey: ["task-count", activeOrg?.org_id, signedInUserId],
    queryFn: () =>
      activeOrg ? fetchTaskCount({ data: { orgId: activeOrg.org_id } }) : { count: 0, unread: 0 },
    enabled: !!activeOrg?.org_id,
    refetchInterval: 30_000,
  });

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

  const isAdmin =
    activeOrg?.role === "admin" ||
    activeOrg?.custom_role === "admin" ||
    activeOrg?.custom_role === "super_admin";
  const permissions = activeOrg?.permissions ?? EMPTY_PERMISSIONS;
  const checkPermission = useCallback(
    (key: PermissionKey) => permissions.includes(key),
    [permissions],
  );
  const setActiveOrg = useCallback(
    (orgId: string) => {
      if (orgId === activeOrgId) return;
      if (activeOrgId)
        queryClient.removeQueries({ predicate: (query) => query.queryKey[1] === activeOrgId });
      setActiveOrgId(orgId);
      storeOrgId(orgId);
    },
    [activeOrgId, queryClient],
  );
  // Sidebar state should not invalidate every page's workspace context.
  const workspaceValue = useMemo<WorkspaceValue | null>(
    () =>
      session && activeOrg
        ? {
            session,
            activeOrg,
            isAdmin,
            hasPermission: checkPermission,
            permissions,
            setActiveOrg,
          }
        : null,
    [session, activeOrg, isAdmin, checkPermission, permissions, setActiveOrg],
  );

  const isDashboardRoute = pathname.replace(/\/+$/, "") === "/dashboard";
  useEffect(() => {
    if (isError || session?.memberships.length === 0 || (workspaceValue && !isDashboardRoute)) {
      finish();
    }
  }, [finish, isDashboardRoute, isError, session, workspaceValue]);

  if (isLoading) {
    return (
      <SkeletonRegion message="Loading workspace…">
        <div className="flex min-h-screen bg-background">
          <div className="hidden w-64 shrink-0 space-y-3 border-r border-sidebar-border bg-sidebar p-4 md:block">
            <Skeleton className="mb-6 h-7 w-28" />
            {Array.from({ length: 6 }, (_, index) => (
              <Skeleton key={index} className="h-8 w-full" />
            ))}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex h-14 items-center justify-between border-b px-4">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="size-8 rounded-full" />
            </div>
            <div className="space-y-4 px-3 py-5 sm:px-6 lg:px-8">
              <Skeleton className="h-7 w-40" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-52 w-full rounded-xl" />
            </div>
          </div>
        </div>
      </SkeletonRegion>
    );
  }

  if (isError || !session) {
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

  if (session.memberships.length === 0) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-4">
        <div className="max-w-md text-center">
          <ZeroGridLogo className="mb-6 justify-center" />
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

  if (!activeOrg || !workspaceValue) return null;

  const navigationProps = {
    session,
    activeOrg,
    isAdmin,
    hasPermission: checkPermission,
    pathname,
    inboxCount,
    taskCount: taskCountData?.count ?? 0,
    unreadTaskCount: taskCountData?.unread ?? 0,
    onNavigate: () => setMobileNavOpen(false),
    onSignOut: signOut,
  };

  return (
    <WorkspaceContext.Provider value={workspaceValue}>
      <div
        ref={shellRef}
        className="workspace-light flex h-[var(--workspace-height,100dvh)] overflow-hidden bg-background text-foreground"
        style={getThemeInlineStyles(effectiveTheme)}
      >
        <div className="hidden h-full shrink-0 md:block">
          <WorkspaceNavigation {...navigationProps} mobile={false} collapsed={sidebarCollapsed} />
        </div>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <a
            href="#workspace-content"
            className="fixed left-4 top-2 z-[100] -translate-y-24 rounded-md bg-primary px-4 py-2 text-primary-foreground focus:translate-y-0"
          >
            Skip to page content
          </a>
          <header className="relative flex h-16 shrink-0 items-center justify-between gap-3 border-b border-border bg-card px-2 sm:px-4 md:px-8">
            <div className="flex min-w-0 items-center gap-2 sm:gap-3">
              <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
                <SheetTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="md:hidden"
                    aria-label="Open workspace navigation"
                  >
                    <Menu />
                  </Button>
                </SheetTrigger>
                <SheetContent
                  data-workspace-navigation
                  side="left"
                  className="workspace-light w-[min(20rem,90vw)] border-0 p-0 data-[state=closed]:duration-150 data-[state=open]:duration-200 [&>button]:text-sidebar-foreground"
                  style={getThemeInlineStyles(effectiveTheme)}
                >
                  <SheetTitle className="sr-only">Workspace navigation</SheetTitle>
                  <SheetDescription className="sr-only">
                    Navigate CRM pages or open your account menu.
                  </SheetDescription>
                  <WorkspaceNavigation {...navigationProps} mobile collapsed={false} />
                </SheetContent>
              </Sheet>
              <Button
                className="hidden md:inline-flex"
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
                  ?.label ??
                  (pathname === "/account"
                    ? "Account settings"
                    : pathname === "/property-evaluation"
                      ? "Property estimation"
                      : "Workspace")}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <WorkspaceSearch
                key={activeOrg.org_id}
                orgId={activeOrg.org_id}
                accessSignature={accessSignature}
              />
              <WorkspaceNotifications
                key={`notifications:${activeOrg.org_id}:${session.userId}`}
                orgId={activeOrg.org_id}
                userId={session.userId}
                canViewLeads={checkPermission("leads.view")}
              />
              <SupportChat
                key={`support:${activeOrg.org_id}:${session.userId}`}
                orgId={activeOrg.org_id}
                userId={session.userId}
                panelHost={supportPanelHost}
              />
            </div>
            {showPageLoading && (
              <span
                role="status"
                className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] overflow-hidden bg-primary/15"
              >
                <span
                  aria-hidden="true"
                  className="zg-loading-travel block h-full w-[30%] rounded-full bg-primary"
                />
                <span className="sr-only">Loading page…</span>
              </span>
            )}
          </header>
          <div className="relative flex min-h-0 flex-1">
            <main
              id="workspace-content"
              data-scroll-restoration-id="workspace-content"
              tabIndex={-1}
              className="workspace-content min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto focus:outline-none"
            >
              <MobileFormDragContext.Provider
                value={
                  pathname === "/dashboard" ||
                  pathname === "/inbox" ||
                  pathname === "/leads" ||
                  pathname.startsWith("/leads/") ||
                  pathname === "/tasks"
                }
              >
                <VisitSync
                  key={activeOrg.org_id + session.userId}
                  orgId={activeOrg.org_id}
                  actorId={session.userId}
                >
                  {!isAdmin && activeOrg.role === "sales" && checkPermission("inbox.view") ? (
                    <SalesLocation key={activeOrg.org_id + session.userId} orgId={activeOrg.org_id}>
                      {children}
                    </SalesLocation>
                  ) : (
                    children
                  )}
                </VisitSync>
              </MobileFormDragContext.Provider>
            </main>
            <div
              ref={setSupportPanelHost}
              className="absolute inset-0 z-40 flex min-h-0 bg-card empty:hidden lg:static lg:w-[min(25rem,34vw)] lg:shrink-0 lg:border-l lg:border-border"
            />
          </div>
        </div>
      </div>
    </WorkspaceContext.Provider>
  );
}

export function StickyPageHeader({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const header = ref.current;
    const container = header?.closest("main");
    if (!header || !container) return;
    const measure = () =>
      container.style.setProperty(
        "--page-header-height",
        `${header.getBoundingClientRect().height + 16}px`,
      );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    return () => {
      observer.disconnect();
      container.style.removeProperty("--page-header-height");
    };
  }, []);
  return (
    <header
      ref={ref}
      className={cn("workspace-page-header sticky top-0 z-20 bg-card shadow-xs", className)}
    >
      {children}
    </header>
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
    <StickyPageHeader className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-border px-4 py-4 md:px-8">
      <div className="min-w-0">
        <h1 className="break-words font-display text-2xl md:text-3xl">{title}</h1>
        {description ? <p className="mt-1 text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {action ? (
        <div className="flex w-full min-w-0 max-w-full flex-wrap items-center gap-2 sm:w-auto [&>div]:flex-wrap">
          {action}
        </div>
      ) : null}
    </StickyPageHeader>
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

export { ListSkeleton } from "@/components/ui/skeleton";
export { OrgLogo } from "./org-logo";
