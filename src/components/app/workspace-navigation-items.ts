import {
  Contact,
  FileText,
  Inbox,
  KeyRound,
  LayoutDashboard,
  ListChecks,
  MessagesSquare,
  Settings,
  Users,
  Users2,
} from "lucide-react";
import type { PermissionKey } from "@/lib/permissions";
type NavItem = {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  showBadge?: boolean;
  permission?: PermissionKey;
  adminOnly?: boolean;
};

export const NAV: NavItem[] = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/inbox", label: "Pre-Leads", icon: Inbox, showBadge: true, permission: "inbox.view" },
  { to: "/leads", label: "Leads", icon: Contact, permission: "leads.view" },
  { to: "/proposals", label: "Proposals", icon: FileText, permission: "proposals.view" },
  { to: "/tasks", label: "Tasks", icon: ListChecks },
  { to: "/customers", label: "Customers", icon: Users2 },
  { to: "/chat", label: "Chat", icon: MessagesSquare },
  { to: "/team", label: "Team", icon: Users, permission: "team.view" },
  {
    to: "/api-keys",
    label: "API Keys",
    icon: KeyRound,
    permission: "api_keys.manage",
    adminOnly: true,
  },
  { to: "/settings", label: "Settings", icon: Settings, permission: "settings.view" },
];
