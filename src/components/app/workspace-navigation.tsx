import { Link } from "@tanstack/react-router";
import { ChevronsUpDown, LogOut, UserRound } from "lucide-react";
import { APP_VERSION } from "@/lib/app-version";
import type { SessionSummary, Membership } from "@/lib/orgs.functions";
import type { PermissionKey } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { OrgLogo } from "./org-logo";
import { ProfileAvatar } from "./profile-avatar";
import { NAV_GROUPS } from "./workspace-navigation-items";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

type NavigationProps = {
  session: SessionSummary;
  activeOrg: Membership;
  isAdmin: boolean;
  hasPermission: (key: PermissionKey) => boolean;
  pathname: string;
  collapsed: boolean;
  mobile: boolean;
  inboxCount: number;
  taskCount: number;
  unreadTaskCount: number;
  onNavigate: () => void;
  onSignOut: () => Promise<void>;
};
export function WorkspaceNavigation({
  session,
  activeOrg,
  isAdmin,
  hasPermission,
  pathname,
  collapsed,
  mobile,
  inboxCount,
  taskCount,
  unreadTaskCount,
  onNavigate,
  onSignOut,
}: NavigationProps) {
  return (
    <aside
      aria-label="Workspace navigation"
      className={cn(
        "flex h-full shrink-0 flex-col bg-sidebar text-sidebar-foreground transition-[width] duration-200 motion-reduce:transition-none",
        !mobile && "border-r border-sidebar-border",
        collapsed ? "w-16" : mobile ? "w-full" : "w-60",
      )}
    >
      <div
        className={cn(
          "flex h-16 shrink-0 items-center border-b border-sidebar-border/70 px-4",
          mobile && "pr-12",
          collapsed && "justify-center px-2",
        )}
      >
        <div className={cn("flex min-w-0 items-center gap-3", collapsed && "justify-center")}>
          <OrgLogo
            key={activeOrg.logo_url ?? activeOrg.org_id}
            url={activeOrg.logo_url}
            name={activeOrg.name}
            className="size-9 shrink-0"
          />
          <div className={cn("min-w-0 flex-1", collapsed ? "hidden" : "block")}>
            <span className="block truncate text-sm font-semibold">{activeOrg.name}</span>
          </div>
        </div>
      </div>

      <nav
        className={cn("min-h-0 flex-1 space-y-3 overflow-y-auto px-2 py-3", !collapsed && "px-3")}
      >
        {NAV_GROUPS.map(({ label: groupLabel, items }) => {
          const visibleItems = items.filter(
            (item) =>
              (!item.adminOnly || isAdmin) && (!item.permission || hasPermission(item.permission)),
          );
          if (!visibleItems.length) return null;
          return (
            <div
              key={groupLabel}
              role="group"
              aria-label={groupLabel}
              className="space-y-0.5 [&+&]:border-t [&+&]:border-sidebar-border/70 [&+&]:pt-3"
            >
              {!collapsed && (
                <p
                  aria-hidden="true"
                  className="px-3 pb-1 text-[11px] font-medium tracking-wide text-sidebar-foreground/65"
                >
                  {groupLabel}
                </p>
              )}
              {visibleItems.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.to || pathname.startsWith(`${item.to}/`);
                const badgeCount =
                  item.to === "/tasks" ? taskCount : item.showBadge ? inboxCount : 0;
                const unreadTasks = item.to === "/tasks" ? unreadTaskCount : 0;
                const countDescription =
                  badgeCount > 0
                    ? item.to === "/tasks"
                      ? `${badgeCount} open`
                      : `${badgeCount} pending`
                    : "";
                const label = [
                  item.label,
                  countDescription,
                  unreadTasks > 0 && `${unreadTasks} unread`,
                ]
                  .filter(Boolean)
                  .join(", ");
                return (
                  <Link
                    to={item.to}
                    key={item.to}
                    onClick={() => onNavigate()}
                    aria-current={active ? "page" : undefined}
                    aria-label={label}
                    title={label}
                    className={cn(
                      "flex min-h-11 w-full cursor-pointer items-center justify-center gap-3 rounded-md px-3 text-sm font-medium active:bg-sidebar-primary active:text-sidebar-primary-foreground motion-safe:transition-colors motion-safe:duration-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sidebar-primary md:min-h-9",
                      !collapsed && "justify-start",
                      active
                        ? "bg-sidebar-primary font-semibold text-sidebar-primary-foreground"
                        : "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-foreground",
                    )}
                  >
                    <span className="relative shrink-0">
                      <Icon className="h-4 w-4" />
                      {unreadTasks > 0 && (
                        <span
                          aria-hidden="true"
                          className="absolute -top-1 -right-1 size-2 rounded-full bg-amber-400"
                        />
                      )}
                    </span>
                    <span className={collapsed ? "hidden" : "inline"}>{item.label}</span>
                    {badgeCount > 0 && !collapsed && (
                      <span
                        aria-hidden="true"
                        className={cn(
                          "ml-auto rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums",
                          active
                            ? "bg-sidebar-primary-foreground/10"
                            : "bg-sidebar-accent text-sidebar-foreground",
                        )}
                      >
                        {badgeCount > 99 ? "99+" : badgeCount}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          );
        })}
      </nav>

      {!collapsed && (
        <div className="shrink-0 border-t border-sidebar-border/70 px-4 py-2 text-[11px] text-sidebar-foreground/65">
          Version {APP_VERSION}
        </div>
      )}

      <div className="shrink-0 border-t border-sidebar-border p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label="Account menu"
              title={session.fullName}
              className={cn(
                "flex h-auto w-full items-center justify-center gap-3 rounded-md px-2 py-2.5 text-left text-sidebar-foreground transition-colors cursor-pointer hover:bg-sidebar-accent hover:text-sidebar-foreground",
                !collapsed && "justify-start px-3",
              )}
            >
              <ProfileAvatar name={session.fullName} path={session.avatarPath} />
              <span className={cn("min-w-0 flex-1", collapsed ? "hidden" : "block")}>
                <span className="block truncate font-medium">{session.fullName}</span>
                <span className="block truncate text-xs font-normal capitalize text-sidebar-foreground/65">
                  {activeOrg.role_name ?? activeOrg.role}
                </span>
              </span>
              {!collapsed && (
                <ChevronsUpDown
                  className="size-3.5 shrink-0 text-sidebar-foreground/65"
                  aria-hidden="true"
                />
              )}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56">
            <DropdownMenuLabel className="truncate">{session.email}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link to="/account" onClick={() => onNavigate()}>
                <UserRound className="mr-2 h-4 w-4" /> Account settings
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onSignOut}>
              <LogOut className="mr-2 h-4 w-4" />
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </aside>
  );
}
