import { userErrorMessage } from "@/lib/user-error";
import { PortalAccounts } from "@/components/app/portal-accounts";
import { ProfileAvatar } from "@/components/app/profile-avatar";
import { ContextualHelp } from "@/components/app/contextual-help";
import { changeSupportAgent, readSupport } from "@/lib/support.functions";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import type { z } from "zod";
import {
  Check,
  Copy,
  Mail,
  Send,
  UserPlus,
  XCircle,
  Clock,
  CheckCircle2,
  Shield,
  AlertTriangle,
} from "lucide-react";

import {
  inviteMember,
  listMembers,
  removeMember,
  getMemberRemovalPreview,
  resendInvite,
  revokeInvite,
  updateMemberRole,
  type Member,
} from "@/lib/team.functions";
import { listRoles, type RoleWithCount } from "@/lib/roles.functions";
import { setUserProposalAccess } from "@/lib/proposals.functions";
import { memberInviteSchema } from "@/lib/schemas";
import { canInviteRole } from "@/lib/invitation-policy";
import { useWorkspace, PageHeader, ListSkeleton } from "@/components/app/workspace";
import { formatDate } from "@/lib/active-org";
import { countLabel } from "@/lib/count-label";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export const Route = createFileRoute("/_authenticated/team")({
  head: () => ({
    meta: [
      { title: "Team — ZeroGrid CRM" },
      { name: "description", content: "Invite teammates and manage roles in your organization." },
      { property: "og:title", content: "Team — ZeroGrid CRM" },
      { property: "og:description", content: "Invite teammates and manage roles." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: TeamPage,
});

type InviteValues = z.infer<typeof memberInviteSchema>;

const supportAccessHelp =
  "Lets a member read and reply to private support requests from teammates and mark them resolved.";
const proposalToolHelp =
  "Controls whether a member can use the Proposal Tool to create customer proposals.";

function TeamPage() {
  const [accountTab, setAccountTab] = useState<"team" | "installers">("team");
  const { activeOrg, isAdmin, hasPermission, session, permissions } = useWorkspace();
  const canViewTeam = hasPermission("team.view");
  const queryClient = useQueryClient();

  const canInvite = isAdmin || hasPermission("team.invite");
  const isSuperAdmin = activeOrg.custom_role === "super_admin";
  const fetchSupport = useServerFn(readSupport);
  const grantSupport = useServerFn(changeSupportAgent);
  const support = useQuery({
    queryKey: ["support", activeOrg.org_id, session.userId, "team"],
    enabled: canViewTeam && isSuperAdmin,
    queryFn: () => fetchSupport({ data: { orgId: activeOrg.org_id } }),
    retry: false,
  });
  const supportAgentMutation = useMutation({
    mutationFn: (input: { userId: string; enabled: boolean }) =>
      grantSupport({ data: { orgId: activeOrg.org_id, ...input } }),
    onSuccess: () => {
      toast.success("Support access updated");
      void queryClient.invalidateQueries({ queryKey: ["support", activeOrg.org_id] });
    },
    onError: (error) =>
      toast.error(userErrorMessage(error, "We couldn’t update the team settings. Try again.")),
  });
  const canManageRoles = isAdmin || hasPermission("team.manage_roles");
  const canManageMember = (member: Member) =>
    canManageRoles &&
    !member.is_owner &&
    !member.is_dev &&
    member.user_id !== session.userId &&
    member.status === "active" &&
    (isSuperAdmin ||
      (member.base_role !== "admin" && member.role !== "admin" && member.role !== "super_admin"));
  const canPerformActions = canInvite || canManageRoles;

  const fetchMembers = useServerFn(listMembers);
  const fetchRoles = useServerFn(listRoles);
  const setRole = useServerFn(updateMemberRole);
  const kick = useServerFn(removeMember);
  const fetchRemovalPreview = useServerFn(getMemberRemovalPreview);
  const revoke = useServerFn(revokeInvite);
  const resend = useServerFn(resendInvite);
  const setProposalAccess = useServerFn(setUserProposalAccess);
  const [pendingRemoval, setPendingRemoval] = useState<{
    action: "remove" | "revoke";
    member: Member;
  } | null>(null);
  const [replacementUserId, setReplacementUserId] = useState("");
  const removalPreview = useQuery({
    queryKey: ["member-removal-preview", activeOrg.org_id, pendingRemoval?.member.user_id],
    queryFn: () =>
      fetchRemovalPreview({
        data: { orgId: activeOrg.org_id, memberUserId: pendingRemoval!.member.user_id },
      }),
    enabled: pendingRemoval?.action === "remove",
    retry: false,
    staleTime: 0,
  });
  const requiresReplacement = Boolean(
    removalPreview.data && removalPreview.data.leadCount + removalPreview.data.taskCount > 0,
  );

  const [linkModalData, setLinkModalData] = useState<{
    email: string;
    link?: string | undefined;
    title: string;
    emailSent?: boolean | undefined;
    emailMessage?: string | undefined;
  } | null>(null);

  const { data: members, isLoading: membersLoading } = useQuery({
    queryKey: ["members", activeOrg.org_id],
    queryFn: () => fetchMembers({ data: { orgId: activeOrg.org_id } }),
    enabled: canViewTeam,
    staleTime: 60_000,
    placeholderData: (prev) => prev,
  });

  const { data: roles } = useQuery({
    queryKey: ["roles", activeOrg.org_id],
    queryFn: () => fetchRoles({ data: { orgId: activeOrg.org_id } }),
    enabled: canViewTeam,
    staleTime: 60_000,
    placeholderData: (prev) => prev,
  });

  const proposalAccessMutation = useMutation({
    mutationFn: (input: { targetUserId: string; allowed: boolean }) =>
      setProposalAccess({
        data: {
          orgId: activeOrg.org_id,
          targetUserId: input.targetUserId,
          allowed: input.allowed,
        },
      }),
    onSuccess: async () => {
      toast.success("Proposal generation permission updated");
      await queryClient.invalidateQueries({ queryKey: ["members", activeOrg.org_id] });
    },
    onError: (e: Error) =>
      toast.error(userErrorMessage(e, "We couldn’t update proposal access. Try again.")),
  });

  const roleMutation = useMutation({
    mutationFn: (input: { memberUserId: string; role: string }) =>
      setRole({ data: { orgId: activeOrg.org_id, ...input } }),
    onSuccess: () => {
      toast.success("Role updated successfully");
      queryClient.invalidateQueries({ queryKey: ["members", activeOrg.org_id] });
      queryClient.invalidateQueries({ queryKey: ["roles", activeOrg.org_id] });
    },
    onError: (e: Error) => toast.error(userErrorMessage(e, "We couldn’t update role. Try again.")),
  });

  const resendMutation = useMutation({
    mutationFn: (member: Member) =>
      resend({
        data: {
          orgId: activeOrg.org_id,
          ...(member.invitation_id
            ? { invitationId: member.invitation_id }
            : { memberUserId: member.user_id }),
        },
      }),
    onSuccess: (result, member) => {
      if (result.unavailable) {
        toast.error(result.emailMessage);
        return;
      }
      toast.success("New invitation link created. Copy it and share it privately.");
      queryClient.invalidateQueries({ queryKey: ["members", activeOrg.org_id] });
      setLinkModalData({
        email: member.email,
        link: result.inviteLink ?? undefined,
        title: "Invitation Link Ready",
        emailSent: result.emailSent,
        emailMessage: result.emailMessage,
      });
    },
    onError: (e: Error) =>
      toast.error(userErrorMessage(e, "We couldn’t resend invite. Try again.")),
  });

  const revokeMutation = useMutation({
    mutationFn: (member: Member) =>
      revoke({
        data: {
          orgId: activeOrg.org_id,
          ...(member.invitation_id
            ? { invitationId: member.invitation_id }
            : { memberUserId: member.user_id }),
        },
      }),
    onSuccess: () => {
      toast.success("Invitation revoked");
      setPendingRemoval(null);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["members", activeOrg.org_id] });
      queryClient.invalidateQueries({ queryKey: ["roles", activeOrg.org_id] });
    },
    onError: (e: Error) =>
      toast.error(userErrorMessage(e, "We couldn’t revoke invite. Try again.")),
  });

  const removeMutation = useMutation({
    mutationFn: (memberUserId: string) => {
      if (!removalPreview.data) throw new Error("Load the removal preview before continuing.");
      return kick({
        data: {
          orgId: activeOrg.org_id,
          memberUserId,
          revision: removalPreview.data.revision,
          ...(replacementUserId ? { replacementUserId } : {}),
        },
      });
    },
    onSuccess: () => {
      toast.success(
        requiresReplacement ? "Member removed and assigned work transferred." : "Member removed.",
      );
      setPendingRemoval(null);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["members", activeOrg.org_id] });
      queryClient.invalidateQueries({ queryKey: ["roles", activeOrg.org_id] });
      for (const key of [
        "leads",
        "lead",
        "tasks",
        "lead-tasks",
        "sales-households",
        "property-assignments",
        "dashboard",
        "workspace-notifications",
        "support",
      ]) {
        void queryClient.invalidateQueries({ queryKey: [key, activeOrg.org_id] });
      }
    },
    onError: (e: Error) => {
      toast.error(userErrorMessage(e, "We couldn’t remove member. Try again."));
      void removalPreview.refetch();
    },
  });

  if (!canViewTeam) {
    return (
      <div className="p-6">
        <h1 className="text-lg font-semibold">Team access restricted</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Your role does not have access to team management.
        </p>
      </div>
    );
  }

  return (
    <>
      <PageHeader
        title="Team"
        description={`Team members and access permissions for ${activeOrg.name}`}
        action={
          accountTab === "team" && canInvite && roles ? (
            <InviteDialog
              orgId={activeOrg.org_id}
              roles={roles.filter((role) =>
                canInviteRole({ role: isAdmin ? "admin" : "sales", permissions }, role),
              )}
              onInviteSuccess={(email, link, emailSent, emailMessage) => {
                setLinkModalData({
                  email,
                  link,
                  title: "Invitation Link Ready",
                  emailSent,
                  emailMessage,
                });
              }}
            />
          ) : undefined
        }
      />
      <div className="p-4 md:p-8 space-y-6">
        {isAdmin && (
          <div className="flex gap-2" aria-label="Account type">
            <Button
              variant={accountTab === "team" ? "default" : "outline"}
              aria-pressed={accountTab === "team"}
              onClick={() => setAccountTab("team")}
            >
              Team members
            </Button>
            <Button
              variant={accountTab === "installers" ? "default" : "outline"}
              aria-pressed={accountTab === "installers"}
              onClick={() => setAccountTab("installers")}
            >
              Installers
            </Button>
          </div>
        )}
        {accountTab === "installers" && isAdmin ? (
          <PortalAccounts key={activeOrg.org_id} orgId={activeOrg.org_id} />
        ) : (
          <>
            {membersLoading || !members ? (
              <ListSkeleton rows={4} />
            ) : (
              <div className="overflow-hidden rounded-lg border border-border bg-card shadow-sm">
                <div className="flex flex-wrap gap-x-3 border-b px-3 text-xs font-medium text-muted-foreground sm:hidden">
                  {isSuperAdmin && (
                    <span className="inline-flex items-center">
                      Support access
                      <ContextualHelp label="Support access" description={supportAccessHelp} />
                    </span>
                  )}
                  <span className="inline-flex items-center">
                    Proposal Tool
                    <ContextualHelp label="Proposal Tool" description={proposalToolHelp} />
                  </span>
                </div>
                <Table mobileLayout="cards">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Member</TableHead>
                      <TableHead>Email</TableHead>
                      <TableHead>Role</TableHead>
                      {isSuperAdmin && (
                        <TableHead>
                          <span className="inline-flex items-center whitespace-nowrap">
                            Support access
                            <span className="hidden sm:inline-flex">
                              <ContextualHelp
                                label="Support access"
                                description={supportAccessHelp}
                              />
                            </span>
                          </span>
                        </TableHead>
                      )}
                      <TableHead>
                        <span className="inline-flex items-center whitespace-nowrap">
                          Proposal Tool
                          <span className="hidden sm:inline-flex">
                            <ContextualHelp label="Proposal Tool" description={proposalToolHelp} />
                          </span>
                        </span>
                      </TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Joined / Invited</TableHead>
                      {canPerformActions ? (
                        <TableHead className="text-right">Actions</TableHead>
                      ) : null}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {members.map((member) => (
                      <TableRow key={member.id} className="hover:bg-muted/40">
                        <TableCell className="font-medium">
                          <div className="flex items-center gap-2">
                            <ProfileAvatar
                              name={member.full_name ?? member.email}
                              path={member.avatar_path}
                            />
                            <span>{member.full_name ?? member.email.split("@")[0]}</span>
                          </div>
                        </TableCell>

                        <TableCell className="text-muted-foreground">{member.email}</TableCell>

                        <TableCell>
                          {canManageMember(member) && roles && !member.invitation_id ? (
                            <Select
                              value={member.role}
                              onValueChange={(newRole) =>
                                roleMutation.mutate({
                                  memberUserId: member.user_id,
                                  role: newRole,
                                })
                              }
                            >
                              <SelectTrigger className="w-36 h-8 text-xs font-medium">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {roles
                                  .filter((r) => isSuperAdmin || r.baseRole !== "admin")
                                  .map((r) => (
                                    <SelectItem key={r.id} value={r.id} className="text-xs">
                                      {r.name}
                                    </SelectItem>
                                  ))}
                              </SelectContent>
                            </Select>
                          ) : (
                            <Badge
                              variant="outline"
                              className={member.role_color ?? "text-xs font-normal capitalize"}
                            >
                              {member.role_name}
                            </Badge>
                          )}
                        </TableCell>

                        {isSuperAdmin && (
                          <TableCell>
                            {support.data?.unavailable ? (
                              "Unavailable"
                            ) : support.isError ? (
                              "Could not load"
                            ) : member.status === "active" && support.data ? (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={supportAgentMutation.isPending}
                                onClick={() =>
                                  supportAgentMutation.mutate({
                                    userId: member.user_id,
                                    enabled: !support.data?.agentIds.includes(member.user_id),
                                  })
                                }
                              >
                                {support.data.agentIds.includes(member.user_id)
                                  ? "Revoke Support"
                                  : "Grant Support"}
                              </Button>
                            ) : member.status === "pending" ? (
                              "Pending invite"
                            ) : (
                              "Loading…"
                            )}
                          </TableCell>
                        )}
                        <TableCell>
                          {canManageMember(member) &&
                          member.role !== "super_admin" &&
                          !member.invitation_id ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="min-h-9 gap-2 whitespace-nowrap bg-card shadow-xs"
                              disabled={proposalAccessMutation.isPending}
                              aria-label={`${member.can_generate_proposals ? "Disable" : "Enable"} Proposal Tool for ${member.full_name ?? member.email}`}
                              onClick={() =>
                                proposalAccessMutation.mutate({
                                  targetUserId: member.user_id,
                                  allowed: !member.can_generate_proposals,
                                })
                              }
                            >
                              <span
                                className={
                                  member.can_generate_proposals
                                    ? "text-emerald-700 dark:text-emerald-400"
                                    : "text-muted-foreground"
                                }
                              >
                                {member.can_generate_proposals ? "Enabled" : "Disabled"}
                              </span>
                              <span className="border-l pl-2 font-semibold">
                                {proposalAccessMutation.isPending &&
                                proposalAccessMutation.variables?.targetUserId === member.user_id
                                  ? "Saving…"
                                  : member.can_generate_proposals
                                    ? "Disable"
                                    : "Enable"}
                              </span>
                            </Button>
                          ) : (
                            <Badge variant="outline" className="text-xs text-muted-foreground">
                              {member.can_generate_proposals ? "Enabled" : "Disabled"}
                            </Badge>
                          )}
                        </TableCell>

                        <TableCell>
                          {member.status === "active" ? (
                            <Badge
                              variant="outline"
                              className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20 text-xs gap-1"
                            >
                              <CheckCircle2 className="h-3 w-3" />
                              Active
                            </Badge>
                          ) : (
                            <Badge
                              variant="outline"
                              className="bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20 text-xs gap-1"
                            >
                              <Clock className="h-3 w-3" />
                              Pending Invite
                            </Badge>
                          )}
                        </TableCell>

                        <TableCell className="text-muted-foreground text-xs">
                          {member.joined_at
                            ? formatDate(member.joined_at)
                            : `Invited ${formatDate(member.invited_at)}`}
                        </TableCell>

                        {canPerformActions ? (
                          <TableCell className="text-right">
                            <div className="flex items-center justify-end gap-1">
                              {member.status === "pending" && canInvite ? (
                                <>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-8 text-xs gap-1"
                                    disabled={resendMutation.isPending}
                                    onClick={() => resendMutation.mutate(member)}
                                  >
                                    <Send className="h-3 w-3" />
                                    New link
                                  </Button>

                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-8 text-xs text-destructive hover:text-destructive hover:bg-destructive/10 gap-1"
                                    disabled={revokeMutation.isPending}
                                    onClick={() => setPendingRemoval({ action: "revoke", member })}
                                  >
                                    <XCircle className="h-3 w-3" />
                                    Revoke
                                  </Button>
                                </>
                              ) : null}

                              {member.invitation_id ||
                              member.role === "super_admin" ||
                              !canManageMember(member) ? null : (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="h-8 text-xs text-muted-foreground hover:text-destructive"
                                  disabled={removeMutation.isPending}
                                  onClick={() => {
                                    setReplacementUserId("");
                                    removeMutation.reset();
                                    setPendingRemoval({ action: "remove", member });
                                  }}
                                >
                                  Remove
                                </Button>
                              )}
                            </div>
                          </TableCell>
                        ) : null}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </>
        )}
      </div>

      <AlertDialog
        open={Boolean(pendingRemoval)}
        onOpenChange={(open) => {
          if (!open && !removeMutation.isPending && !revokeMutation.isPending)
            setPendingRemoval(null);
        }}
      >
        <AlertDialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingRemoval?.action === "revoke" ? "Revoke invitation?" : "Remove team member?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingRemoval?.action === "revoke"
                ? `Cancel the pending invitation for ${pendingRemoval.member.email} in ${activeOrg.name}.`
                : `Remove ${pendingRemoval?.member.full_name || pendingRemoval?.member.email} from ${activeOrg.name} and revoke their outstanding invitations to this workspace.`}{" "}
              Their account and access to other workspaces will be kept.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {pendingRemoval?.action === "remove" && (
            <div className="space-y-4">
              {removalPreview.isPending ? (
                <p role="status" className="text-sm text-muted-foreground">
                  Checking assigned work…
                </p>
              ) : removalPreview.isError ? (
                <div className="space-y-2">
                  <p role="alert" className="text-sm text-destructive">
                    {userErrorMessage(
                      removalPreview.error,
                      "We couldn’t load the member’s removal details. Try again.",
                    )}
                  </p>
                  <Button
                    variant="outline"
                    disabled={removalPreview.isFetching}
                    onClick={() => void removalPreview.refetch()}
                  >
                    Retry preview
                  </Button>
                </div>
              ) : (
                removalPreview.data && (
                  <>
                    <p className="text-sm">
                      {removalPreview.data.preleadCount}{" "}
                      {countLabel(removalPreview.data.preleadCount, "Pre-Lead")}
                      {" · "}
                      {removalPreview.data.leadCount - removalPreview.data.preleadCount}{" "}
                      {countLabel(
                        removalPreview.data.leadCount - removalPreview.data.preleadCount,
                        "Lead",
                      )}
                      {" · "}
                      {removalPreview.data.taskCount}{" "}
                      {countLabel(removalPreview.data.taskCount, "task")} (
                      {removalPreview.data.openTaskCount} open).
                    </p>
                    {!!removalPreview.data.leadCount && (
                      <details className="rounded-md border p-3">
                        <summary className="cursor-pointer text-sm font-medium">
                          Affected Pre-Leads and Leads
                        </summary>
                        <ul className="mt-2 max-h-36 space-y-2 overflow-y-auto text-sm">
                          {removalPreview.data.leads.map((lead) => (
                            <li key={lead.id} className="break-words">
                              {lead.name}{" "}
                              <span className="text-muted-foreground">
                                · {lead.isPrelead ? "Pre-Lead" : "Lead"}
                                {lead.archived ? " · Archived" : ""}
                              </span>
                            </li>
                          ))}
                        </ul>
                        {removalPreview.data.leadCount > 50 && (
                          <p className="mt-2 text-xs text-muted-foreground">
                            Showing the first 50. All {removalPreview.data.leadCount} households
                            will transfer.
                          </p>
                        )}
                      </details>
                    )}
                    {!!removalPreview.data.taskCount && (
                      <details className="rounded-md border p-3">
                        <summary className="cursor-pointer text-sm font-medium">
                          Affected tasks
                        </summary>
                        <ul className="mt-2 max-h-36 space-y-2 overflow-y-auto text-sm">
                          {removalPreview.data.tasks.map((task) => (
                            <li key={task.id} className="break-words">
                              {task.title}
                              <span className="text-muted-foreground">
                                {" "}
                                · {task.status === "open" ? "Open" : "Completed"}
                              </span>
                            </li>
                          ))}
                        </ul>
                        {removalPreview.data.taskCount > 50 && (
                          <p className="mt-2 text-xs text-muted-foreground">
                            Showing the first 50. All {removalPreview.data.taskCount} tasks will
                            transfer.
                          </p>
                        )}
                      </details>
                    )}
                    {requiresReplacement && (
                      <div className="space-y-2">
                        <Label htmlFor="removal-replacement">Transfer assigned work to</Label>
                        <Select
                          value={replacementUserId}
                          onValueChange={setReplacementUserId}
                          disabled={removeMutation.isPending}
                        >
                          <SelectTrigger id="removal-replacement">
                            <SelectValue placeholder="Choose a replacement member" />
                          </SelectTrigger>
                          <SelectContent>
                            {removalPreview.data.replacements.map((member) => (
                              <SelectItem key={member.userId} value={member.userId}>
                                {member.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <p className="text-xs text-muted-foreground">
                          This member takes over all assignments, including archived households and
                          completed tasks. Other assignees on shared tasks stay assigned.
                        </p>
                        {!removalPreview.data.replacements.length && (
                          <p role="alert" className="text-sm text-destructive">
                            Add an active replacement member before removing this person.
                          </p>
                        )}
                      </div>
                    )}
                    {removalPreview.isFetching && (
                      <p role="status" className="text-xs text-muted-foreground">
                        Updating preview…
                      </p>
                    )}
                    {removeMutation.error && (
                      <p role="alert" className="text-sm text-destructive">
                        {userErrorMessage(
                          removeMutation.error,
                          "We couldn’t remove the team member. Try again.",
                        )}
                      </p>
                    )}
                  </>
                )
              )}
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removeMutation.isPending || revokeMutation.isPending}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={
                removeMutation.isPending ||
                revokeMutation.isPending ||
                (pendingRemoval?.action === "remove" &&
                  (!removalPreview.data ||
                    removalPreview.isError ||
                    removalPreview.isFetching ||
                    (requiresReplacement &&
                      !removalPreview.data.replacements.some(
                        (member) => member.userId === replacementUserId,
                      ))))
              }
              onClick={(event) => {
                event.preventDefault();
                if (!pendingRemoval) return;
                if (pendingRemoval.action === "revoke")
                  revokeMutation.mutate(pendingRemoval.member);
                else removeMutation.mutate(pendingRemoval.member.user_id);
              }}
            >
              {removeMutation.isPending || revokeMutation.isPending
                ? "Please wait…"
                : pendingRemoval?.action === "revoke"
                  ? "Revoke invitation"
                  : requiresReplacement
                    ? "Transfer work and remove"
                    : "Remove member"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Direct Invitation Link Modal */}
      {linkModalData && (
        <InviteLinkDialog
          data={linkModalData}
          open={Boolean(linkModalData)}
          onOpenChange={(o) => {
            if (!o) setLinkModalData(null);
          }}
        />
      )}
    </>
  );
}

function InviteDialog({
  orgId,
  roles,
  onInviteSuccess,
}: {
  orgId: string;
  roles: RoleWithCount[];
  onInviteSuccess: (
    email: string,
    link?: string,
    emailSent?: boolean,
    emailMessage?: string,
  ) => void;
}) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const invite = useServerFn(inviteMember);
  const defaultRoleId = roles.find((role) => role.id === "sales")?.id ?? roles[0]?.id ?? "";

  const form = useForm<InviteValues>({
    resolver: zodResolver(memberInviteSchema) as never,
    defaultValues: { email: "", full_name: "", role: defaultRoleId },
  });

  const selectedRoleId = form.watch("role");
  const selectedRole = roles.find((r) => r.id === selectedRoleId) || roles[0];

  const mutation = useMutation({
    mutationFn: (values: InviteValues) => invite({ data: { orgId, member: values } }),
    onSuccess: (result, values) => {
      if (result.unavailable) {
        toast.error(result.emailMessage);
        return;
      }
      toast.success("Invitation link created. Copy it and send it to your teammate.");
      setOpen(false);
      const email = values.email;
      form.reset({ email: "", full_name: "", role: defaultRoleId });
      queryClient.invalidateQueries({ queryKey: ["members", orgId] });
      queryClient.invalidateQueries({ queryKey: ["roles", orgId] });
      onInviteSuccess(email, result.inviteLink ?? undefined, result.emailSent, result.emailMessage);
    },
    onError: (e: Error) =>
      toast.error(userErrorMessage(e, "We couldn’t send the invite. Try again.")),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button className="gap-2">
          <UserPlus className="h-4 w-4" />
          Invite Team Member
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Invite Team Member</DialogTitle>
          <DialogDescription>
            Invite a teammate to collaborate in your ZeroGrid workspace with customized role
            permissions.
          </DialogDescription>
        </DialogHeader>

        <form
          id="invite-form"
          className="space-y-4 py-2"
          onSubmit={form.handleSubmit((values) => mutation.mutate(values))}
          noValidate
        >
          <div className="space-y-2">
            <Label htmlFor="full_name">Full Name *</Label>
            <Input id="full_name" placeholder="e.g. Alex Morgan" {...form.register("full_name")} />
            {form.formState.errors.full_name ? (
              <p className="text-xs text-destructive">{form.formState.errors.full_name.message}</p>
            ) : null}
          </div>

          <div className="space-y-2">
            <Label htmlFor="invite-email">Email Address *</Label>
            <Input
              id="invite-email"
              type="email"
              placeholder="alex@example.com"
              {...form.register("email")}
            />
            {form.formState.errors.email ? (
              <p className="text-xs text-destructive">{form.formState.errors.email.message}</p>
            ) : null}
          </div>

          <div className="space-y-2">
            <Label>Assigned Role</Label>
            <Select
              defaultValue="sales"
              value={form.watch("role")}
              onValueChange={(v) => form.setValue("role", v)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {roles.map((r) => (
                  <SelectItem key={r.id} value={r.id}>
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{r.name}</span>
                      {r.isSystem && (
                        <span className="text-[11px] text-muted-foreground">(Default)</span>
                      )}
                    </div>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {roles.length === 0 && (
              <p className="text-xs text-muted-foreground">
                Your role cannot invite any available team roles.
              </p>
            )}
            {selectedRole && (
              <div className="rounded-md bg-muted/60 p-2.5 text-xs text-muted-foreground mt-1 space-y-1">
                <p className="font-medium text-foreground">{selectedRole.description}</p>
                <p className="text-[11px]">
                  Includes {selectedRole.permissions.length} functional permissions.
                </p>
              </div>
            )}
          </div>
        </form>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="invite-form"
            disabled={mutation.isPending || roles.length === 0}
          >
            {mutation.isPending ? "Creating link…" : "Create Invite Link"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function InviteLinkDialog({
  data,
  open,
  onOpenChange,
}: {
  data: {
    email: string;
    link?: string | undefined;
    title: string;
    emailSent?: boolean | undefined;
    emailMessage?: string | undefined;
  };
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [copied, setCopied] = useState(false);

  function copyToClipboard() {
    if (!data.link) return;
    navigator.clipboard
      .writeText(data.link)
      .then(() => {
        setCopied(true);
        toast.success("Invitation link copied to clipboard");
        setTimeout(() => setCopied(false), 2500);
      })
      .catch(() => toast.error("Could not copy. Select and copy the link manually."));
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="flex items-center gap-2 text-emerald-600">
            <CheckCircle2 className="h-5 w-5" />
            <DialogTitle>{data.title}</DialogTitle>
          </div>
          <DialogDescription>
            Invitation details for{" "}
            <span className="font-semibold text-foreground">{data.email}</span>.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {data.emailSent ? (
            <div className="rounded-md bg-emerald-500/10 border border-emerald-500/20 p-3 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>
                Invitation email was successfully dispatched to <strong>{data.email}</strong>.
              </span>
            </div>
          ) : (
            <div className="rounded-md bg-amber-500/10 border border-amber-500/25 p-3 text-xs text-amber-800 dark:text-amber-300 space-y-1">
              <div className="flex items-center gap-1.5 font-semibold text-amber-900 dark:text-amber-200">
                <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                <span>Share this link manually</span>
              </div>
              <p className="text-[11px] leading-relaxed text-amber-800/90 dark:text-amber-300/90">
                {data.emailMessage ||
                  "Copy the link below and send it privately to the invited person. No email was sent."}
              </p>
            </div>
          )}

          {data.link ? (
            <div className="space-y-2">
              <Label className="text-xs text-muted-foreground">
                Invitation link (expires in 7 days):
              </Label>
              <div className="flex items-center gap-2">
                <Input
                  readOnly
                  value={data.link}
                  className="text-xs font-mono bg-muted/50 truncate select-all"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="shrink-0 gap-1.5"
                  onClick={copyToClipboard}
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy
                    </>
                  )}
                </Button>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Send only to the intended person. New users can create their account; existing users
                must sign in with the invited email. The link works once. Use New link to replace
                it.
              </p>
            </div>
          ) : null}
        </div>

        <DialogFooter>
          <Button onClick={() => onOpenChange(false)} className="w-full sm:w-auto">
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
