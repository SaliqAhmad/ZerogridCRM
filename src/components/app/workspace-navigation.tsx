import { Link } from "@tanstack/react-router";
import { LogOut, UserRound } from "lucide-react";
import type { SessionSummary, Membership } from "@/lib/orgs.functions";
import type { PermissionKey } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { OrgLogo } from "./org-logo";
import { ProfileAvatar } from "./profile-avatar";
import { NAV } from "./workspace-navigation-items";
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
        "flex h-full shrink-0 flex-col overflow-y-auto border-r border-sidebar-border bg-sidebar transition-[width] duration-200 motion-reduce:transition-none",
        collapsed ? "w-16" : mobile ? "w-full" : "w-60",
      )}
    >
      {/* Static organization header */}
      <div
        className={cn(
          "flex h-20 items-center px-4",
          mobile && "pr-12",
          collapsed ? "justify-center px-2" : "justify-start",
        )}
      >
        <div className={cn("flex min-w-0 items-center gap-3", collapsed && "justify-center")}>
          <OrgLogo
            key={activeOrg.logo_url ?? activeOrg.org_id}
            url={activeOrg.logo_url}
            name={activeOrg.name}
            className="h-8 w-8"
          />
          <div className={cn("min-w-0 flex-1", collapsed ? "hidden" : "block")}>
            <span className="block truncate font-medium text-sidebar-foreground">
              {activeOrg.name}
            </span>
            <span className="block text-xs font-normal text-muted-foreground capitalize">
              {activeOrg.role_name ?? (activeOrg.role === "admin" ? "Admin" : "Sales")}
            </span>
          </div>
        </div>
      </div>

      <nav className={cn("flex-1 space-y-1 px-2", !collapsed && "px-3")}>
        <p
          className={cn(
            "px-3 pb-2 text-[11px] font-medium uppercase text-muted-foreground",
            collapsed ? "hidden" : "block",
          )}
        >
          Workspace
        </p>
        {NAV.filter((item) => {
          if (item.adminOnly && !isAdmin) return false;
          if (item.permission && !hasPermission(item.permission)) return false;
          return true;
        }).map((item) => {
          const Icon = item.icon;
          const active = pathname === item.to || pathname.startsWith(`${item.to}/`);
          const badgeCount = item.to === "/tasks" ? taskCount : item.showBadge ? inboxCount : 0;
          const unreadTasks = item.to === "/tasks" ? unreadTaskCount : 0;
          const label = unreadTasks
            ? item.label + ", " + unreadTasks + " unread assignments"
            : item.label;
          return (
            <Link
              to={item.to}
              key={item.to}
              onClick={() => onNavigate()}
              aria-current={active ? "page" : undefined}
              aria-label={label}
              title={label}
              className={cn(
                "flex min-h-11 w-full items-center justify-center gap-3 rounded-md px-3 text-sm font-medium transition-colors cursor-pointer",
                !collapsed && "justify-start",
                active
                  ? "bg-sidebar-primary text-sidebar-primary-foreground font-semibold shadow-xs"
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
                <span className="ml-auto inline-flex items-center justify-center rounded-full bg-[#c6f279] px-2 py-0.5 text-[10px] font-bold text-[#0c2417] shadow-xs">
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
            collapsed && "hidden",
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
                !collapsed && "justify-start px-3",
              )}
            >
              <ProfileAvatar name={session.fullName} path={session.avatarPath} />
              <span className={cn("min-w-0 flex-1", collapsed ? "hidden" : "block")}>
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
