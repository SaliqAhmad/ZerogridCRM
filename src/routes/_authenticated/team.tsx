import { userErrorMessage } from "@/lib/user-error";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { PortalAccounts } from "@/components/app/portal-accounts";
import { ProfileAvatar } from "@/components/app/profile-avatar";
import { changeSupportAgent, readSupport } from "@/lib/support.functions";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useRef, useState, type ReactNode } from "react";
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
  ChevronDown,
  Search,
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
import { badgeVariants } from "@/components/ui/badge-variants";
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

export const Route = createFileRoute("/_authenticated/team")({
  head: () => ({
    meta: [
      { title: "Users — ZeroGrid CRM" },
      { name: "description", content: "Invite teammates and manage roles in your organization." },
      { property: "og:title", content: "Users — ZeroGrid CRM" },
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
  const [memberSearch, setMemberSearch] = useState("");
  const [memberStatus, setMemberStatus] = useState<"all" | Member["status"]>("all");
  const memberSearchInput = useRef<HTMLInputElement>(null);
  const memberActionTrigger = useRef<HTMLElement | null>(null);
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
    onSuccess: async () => {
      toast.success("Support access updated");
      await queryClient.invalidateQueries({ queryKey: ["support", activeOrg.org_id] });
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

  const membersQuery = useQuery({
    queryKey: ["members", activeOrg.org_id],
    queryFn: () => fetchMembers({ data: { orgId: activeOrg.org_id } }),
    enabled: canViewTeam,
    staleTime: 60_000,
  });
  const { data: members } = membersQuery;

  const rolesQuery = useQuery({
    queryKey: ["roles", activeOrg.org_id],
    queryFn: () => fetchRoles({ data: { orgId: activeOrg.org_id } }),
    enabled: canViewTeam,
    staleTime: 60_000,
  });
  const { data: roles } = rolesQuery;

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
    onSuccess: async () => {
      toast.success("Role updated successfully");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["members", activeOrg.org_id] }),
        queryClient.invalidateQueries({ queryKey: ["roles", activeOrg.org_id] }),
      ]);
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
        toast.error(
          "Invitation links are temporarily unavailable. Contact your workspace administrator.",
        );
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

  const term = memberSearch.trim().toLocaleLowerCase();
  const visibleMembers = members?.filter(
    (member) =>
      (memberStatus === "all" || member.status === memberStatus) &&
      [member.full_name, member.email, member.role_name].some((value) =>
        value?.toLocaleLowerCase().includes(term),
      ),
  );
  const restoreMemberActionFocus = (event: Event) => {
    const trigger = memberActionTrigger.current;
    if (!trigger) return;
    event.preventDefault();
    memberActionTrigger.current = null;
    (trigger.isConnected ? trigger : memberSearchInput.current)?.focus();
  };

  return (
    <>
      <PageHeader
        title="Users"
        description={`Manage ${isAdmin ? "team members and installers" : "team members"} in ${activeOrg.name}.`}
        action={
          accountTab === "team" && canInvite && roles ? (
            <InviteDialog
              orgId={activeOrg.org_id}
              members={members ?? []}
              roles={roles.filter((role) =>
                canInviteRole({ role: isAdmin ? "admin" : "sales", permissions }, role),
              )}
              onInviteSuccess={(email, link, emailSent, emailMessage) => {
                memberActionTrigger.current = null;
                setLinkModalData({
                  email,
                  link,
                  title: "Invitation Link Ready",
                  emailSent,
                  emailMessage,
                });
              }}
            />
          ) : accountTab === "team" && canInvite && rolesQuery.isPending ? (
            <Button disabled>
              <LoadingSpinner /> Invite team member
            </Button>
          ) : undefined
        }
      />
      <div className="space-y-4 px-3 py-4 sm:px-4 md:space-y-6 md:p-8">
        {isAdmin && (
          <div
            className="inline-flex max-w-full gap-1 rounded-lg border bg-muted p-1"
            role="group"
            aria-label="Account type"
          >
            <Button
              variant={accountTab === "team" ? "default" : "ghost"}
              aria-pressed={accountTab === "team"}
              className="min-h-11 px-3 sm:min-h-9"
              onClick={() => setAccountTab("team")}
            >
              Team members
            </Button>
            <Button
              variant={accountTab === "installers" ? "default" : "ghost"}
              aria-pressed={accountTab === "installers"}
              className="min-h-11 px-3 sm:min-h-9"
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
            {!!members?.length && (
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative w-full sm:max-w-sm">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <Input
                    ref={memberSearchInput}
                    type="search"
                    aria-label="Search team members"
                    placeholder="Search team members"
                    value={memberSearch}
                    onChange={(event) => setMemberSearch(event.target.value)}
                    className="min-h-11 bg-card pl-9"
                  />
                </div>
                <Select
                  value={memberStatus}
                  onValueChange={(value: typeof memberStatus) => setMemberStatus(value)}
                >
                  <SelectTrigger
                    aria-label="Filter team members by status"
                    className="h-11 w-auto min-w-36 bg-card"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All statuses</SelectItem>
                    <SelectItem value="active">Active</SelectItem>
                    <SelectItem value="pending">Pending invite</SelectItem>
                  </SelectContent>
                </Select>
                <p role="status" className="text-sm text-muted-foreground sm:ml-auto">
                  {visibleMembers?.length ?? 0}{" "}
                  {countLabel(visibleMembers?.length ?? 0, "team member")}
                  {(term || memberStatus !== "all") && ` of ${members.length}`}
                </p>
              </div>
            )}
            {rolesQuery.isError && !roles && canPerformActions && (
              <div className="flex flex-wrap items-center gap-3 rounded-md border bg-card p-3">
                <p role="alert" className="text-sm">
                  {userErrorMessage(
                    rolesQuery.error,
                    "We couldn’t load roles. Retry to manage roles and invitations.",
                  )}
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={rolesQuery.isFetching}
                  onClick={() => void rolesQuery.refetch()}
                >
                  {rolesQuery.isFetching && <LoadingSpinner />} Retry roles
                </Button>
              </div>
            )}
            {!members && membersQuery.isError ? (
              <div className="space-y-3 rounded-lg border bg-card p-5">
                <p role="alert" className="text-sm">
                  {userErrorMessage(
                    membersQuery.error,
                    "We couldn’t load team members. Try again.",
                  )}
                </p>
                <Button
                  variant="outline"
                  disabled={membersQuery.isFetching}
                  onClick={() => void membersQuery.refetch()}
                >
                  {membersQuery.isFetching && <LoadingSpinner />} Retry team members
                </Button>
              </div>
            ) : !members ? (
              <ListSkeleton rows={4} layout="people" message="Loading team members…" />
            ) : members.length === 0 ? (
              <p className="rounded-lg border border-dashed bg-card p-5 text-sm text-muted-foreground">
                No team members or pending invitations to show.
              </p>
            ) : visibleMembers?.length === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4">
                <p className="text-sm text-muted-foreground">No team members match your filters.</p>
                <Button
                  variant="outline"
                  onClick={() => {
                    setMemberSearch("");
                    setMemberStatus("all");
                    memberSearchInput.current?.focus();
                  }}
                >
                  Clear filters
                </Button>
              </div>
            ) : (
              <div className="overflow-hidden rounded-xl border bg-card">
                <div
                  aria-hidden="true"
                  className="hidden grid-cols-[minmax(0,2fr)_minmax(0,1fr)_8rem_5.5rem] gap-4 border-b bg-muted/40 px-4 py-2.5 text-xs font-medium text-muted-foreground sm:grid"
                >
                  <span>Member</span>
                  <span>Role</span>
                  <span>Status</span>
                </div>
                <ul role="list" aria-label="Team members" className="divide-y divide-border">
                  {visibleMembers?.map((member) => {
                    const name = member.full_name ?? member.email.split("@")[0];
                    const editable = canManageMember(member) && !member.invitation_id;
                    const supportGranted = support.data?.agentIds.includes(member.user_id);
                    const proposalEnabled = member.can_generate_proposals;
                    return (
                      <li key={member.id}>
                        <details name="workspace-team-members" className="group open:bg-muted/25">
                          <summary className="grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-2 px-3 py-3 hover:bg-muted/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_8rem_5.5rem] sm:gap-x-4 sm:px-4 [&::-webkit-details-marker]:hidden">
                            <span className="col-start-1 row-start-1 flex min-w-0 items-center gap-3">
                              <ProfileAvatar
                                name={member.full_name ?? member.email}
                                path={member.avatar_path}
                                className="size-9 shrink-0"
                              />
                              <span className="min-w-0">
                                <span className="block text-sm font-semibold [overflow-wrap:anywhere]">
                                  {name}
                                </span>
                                <span className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">
                                  {member.email}
                                </span>
                              </span>
                            </span>
                            <span className="col-span-2 col-start-1 row-start-2 flex flex-wrap items-center gap-2 sm:contents">
                              <span className="min-w-0 sm:col-start-2 sm:row-start-1">
                                <span className="inline-flex max-w-full rounded-md border bg-card px-2 py-0.5 text-xs font-medium [overflow-wrap:anywhere]">
                                  {member.role_name}
                                </span>
                              </span>
                              <span className="sm:col-start-3 sm:row-start-1">
                                <MemberStatus status={member.status} />
                              </span>
                            </span>
                            <span className="col-start-2 row-start-1 flex min-h-10 items-center gap-1 justify-self-end text-xs font-medium text-muted-foreground sm:col-start-4">
                              Details
                              <ChevronDown
                                className="size-4 group-open:rotate-180"
                                aria-hidden="true"
                              />
                            </span>
                          </summary>
                          <div className="border-t px-3 pb-3 sm:px-4">
                            <p className="py-3 text-xs text-muted-foreground">
                              {member.joined_at
                                ? `Joined ${formatDate(member.joined_at)}`
                                : `Invited ${formatDate(member.invited_at)}`}
                            </p>
                            {member.status === "active" ? (
                              <>
                                <dl className="divide-y divide-border border-y">
                                  {editable && roles && (
                                    <MemberSetting title="Workspace role">
                                      <Select
                                        value={member.role}
                                        disabled={roleMutation.isPending}
                                        onValueChange={(role) =>
                                          roleMutation.mutate({
                                            memberUserId: member.user_id,
                                            role,
                                          })
                                        }
                                      >
                                        <SelectTrigger
                                          aria-label={`Role for ${name}`}
                                          className="min-h-11 w-full min-w-36 bg-card sm:w-auto"
                                        >
                                          {roleMutation.isPending &&
                                            roleMutation.variables?.memberUserId ===
                                              member.user_id && <LoadingSpinner />}
                                          <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                          {roles
                                            .filter(
                                              (role) => isSuperAdmin || role.baseRole !== "admin",
                                            )
                                            .map((role) => (
                                              <SelectItem key={role.id} value={role.id}>
                                                {role.name}
                                              </SelectItem>
                                            ))}
                                        </SelectContent>
                                      </Select>
                                    </MemberSetting>
                                  )}
                                  {isSuperAdmin && (
                                    <MemberSetting
                                      title="Support access"
                                      description={
                                        support.data?.unavailable
                                          ? "Unavailable"
                                          : supportGranted === undefined
                                            ? support.isError
                                              ? "Couldn’t load support access."
                                              : "Loading support access…"
                                            : supportGranted
                                              ? "Granted"
                                              : "Not granted"
                                      }
                                      help={supportAccessHelp}
                                    >
                                      {support.data?.unavailable ? null : support.isError ? (
                                        <Button
                                          variant="outline"
                                          className="min-h-11"
                                          disabled={support.isFetching}
                                          onClick={() => void support.refetch()}
                                        >
                                          {support.isFetching && <LoadingSpinner />} Retry support
                                          access
                                        </Button>
                                      ) : supportGranted !== undefined ? (
                                        <Button
                                          variant="outline"
                                          className="min-h-11"
                                          disabled={supportAgentMutation.isPending}
                                          onClick={() =>
                                            supportAgentMutation.mutate({
                                              userId: member.user_id,
                                              enabled: !supportGranted,
                                            })
                                          }
                                        >
                                          {supportAgentMutation.isPending &&
                                            supportAgentMutation.variables?.userId ===
                                              member.user_id && <LoadingSpinner />}
                                          {supportGranted ? "Revoke support" : "Grant support"}
                                        </Button>
                                      ) : null}
                                    </MemberSetting>
                                  )}
                                  <MemberSetting
                                    title="Proposal Tool"
                                    description={proposalEnabled ? "Enabled" : "Disabled"}
                                    help={proposalToolHelp}
                                  >
                                    {editable && member.role !== "super_admin" && (
                                      <Button
                                        variant="outline"
                                        className="min-h-11"
                                        disabled={proposalAccessMutation.isPending}
                                        aria-label={`${proposalEnabled ? "Disable" : "Enable"} Proposal Tool for ${name}`}
                                        onClick={() =>
                                          proposalAccessMutation.mutate({
                                            targetUserId: member.user_id,
                                            allowed: !proposalEnabled,
                                          })
                                        }
                                      >
                                        {proposalAccessMutation.isPending &&
                                          proposalAccessMutation.variables?.targetUserId ===
                                            member.user_id && <LoadingSpinner />}
                                        {proposalEnabled ? "Disable" : "Enable"}
                                      </Button>
                                    )}
                                  </MemberSetting>
                                </dl>
                                {editable && member.role !== "super_admin" && (
                                  <Button
                                    variant="ghost"
                                    className="mt-2 min-h-11 text-destructive hover:text-destructive"
                                    disabled={removeMutation.isPending}
                                    onClick={(event) => {
                                      memberActionTrigger.current = event.currentTarget;
                                      setReplacementUserId("");
                                      removeMutation.reset();
                                      setPendingRemoval({ action: "remove", member });
                                    }}
                                  >
                                    Remove from workspace
                                  </Button>
                                )}
                              </>
                            ) : (
                              <div className="space-y-3">
                                <p className="text-xs text-muted-foreground">
                                  Proposal Tool {proposalEnabled ? "enabled" : "disabled"}
                                </p>
                                {canInvite && (
                                  <div className="flex flex-wrap gap-2">
                                    <Button
                                      variant="outline"
                                      className="min-h-11"
                                      disabled={resendMutation.isPending}
                                      onClick={(event) => {
                                        memberActionTrigger.current = event.currentTarget;
                                        resendMutation.mutate(member);
                                      }}
                                    >
                                      {resendMutation.isPending &&
                                      resendMutation.variables?.id === member.id ? (
                                        <LoadingSpinner />
                                      ) : (
                                        <Send aria-hidden="true" />
                                      )}
                                      New invitation link
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      className="min-h-11 text-destructive hover:text-destructive"
                                      disabled={revokeMutation.isPending}
                                      onClick={(event) => {
                                        memberActionTrigger.current = event.currentTarget;
                                        setPendingRemoval({ action: "revoke", member });
                                      }}
                                    >
                                      <XCircle aria-hidden="true" />
                                      Revoke invitation
                                    </Button>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        </details>
                      </li>
                    );
                  })}
                </ul>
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
        <AlertDialogContent
          className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
          onCloseAutoFocus={restoreMemberActionFocus}
        >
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
                <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
                  <LoadingSpinner />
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
                    {removalPreview.isFetching && <LoadingSpinner />} Retry preview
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
              {(removeMutation.isPending || revokeMutation.isPending) && <LoadingSpinner />}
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
          onCloseAutoFocus={restoreMemberActionFocus}
          onOpenChange={(o) => {
            if (!o) setLinkModalData(null);
          }}
        />
      )}
    </>
  );
}

function MemberSetting({
  title,
  description,
  help,
  children,
}: {
  title: string;
  description?: string;
  help?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
      <div className="min-w-0 max-w-full flex-1 basis-48">
        <dt className="text-sm font-medium">{title}</dt>
        {description && <dd className="text-xs text-muted-foreground">{description}</dd>}
        {help && <dd className="mt-1 text-xs text-muted-foreground">{help}</dd>}
      </div>
      {children && <dd className="w-full sm:w-auto">{children}</dd>}
    </div>
  );
}

function MemberStatus({ status }: { status: Member["status"] }) {
  return status === "active" ? (
    <span
      className={badgeVariants({
        variant: "outline",
        className: "gap-1 border-positive/20 bg-positive-soft text-positive",
      })}
    >
      <CheckCircle2 className="size-3" aria-hidden="true" />
      Active
    </span>
  ) : (
    <span
      className={badgeVariants({
        variant: "outline",
        className: "gap-1 border-amber-500/20 bg-amber-500/10 text-amber-700 dark:text-amber-400",
      })}
    >
      <Clock className="size-3" aria-hidden="true" />
      Pending invite
    </span>
  );
}

function InviteDialog({
  orgId,
  members,
  roles,
  onInviteSuccess,
}: {
  orgId: string;
  members: Member[];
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
        form.setError("root", {
          message:
            "Invitation links are temporarily unavailable. Contact your workspace administrator.",
        });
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
    onError: (e: Error) => {
      const message = userErrorMessage(e, "We couldn’t create the invitation link. Try again.");
      if (/pending invitation already exists/i.test(message)) form.setError("email", { message });
      else form.setError("root", { message });
    },
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!mutation.isPending) setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <Button className="min-h-11 gap-2 sm:min-h-9">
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
          aria-busy={mutation.isPending}
          onSubmit={form.handleSubmit((values) => {
            if (mutation.isPending) return;
            const existing = members.find(
              (member) => member.email.trim().toLowerCase() === values.email.toLowerCase(),
            );
            if (existing?.status === "active") {
              form.setError(
                "email",
                {
                  message:
                    "This person is already a team member. Manage their access in the Team members list.",
                },
                { shouldFocus: true },
              );
              return;
            }
            mutation.mutate(values);
          })}
          noValidate
        >
          <div className="space-y-2">
            <Label htmlFor="full_name">Full Name *</Label>
            <Input
              id="full_name"
              placeholder="e.g. Alex Morgan"
              autoComplete="name"
              disabled={mutation.isPending}
              aria-invalid={!!form.formState.errors.full_name}
              aria-describedby={form.formState.errors.full_name ? "invite-name-error" : undefined}
              {...form.register("full_name")}
            />
            {form.formState.errors.full_name ? (
              <p id="invite-name-error" role="alert" className="text-xs text-destructive">
                {form.formState.errors.full_name.message}
              </p>
            ) : null}
          </div>

          <div className="space-y-2">
            <Label htmlFor="invite-email">Email Address *</Label>
            <Input
              id="invite-email"
              type="email"
              autoComplete="email"
              disabled={mutation.isPending}
              aria-invalid={!!form.formState.errors.email}
              aria-describedby={form.formState.errors.email ? "invite-email-error" : undefined}
              placeholder="alex@example.com"
              {...form.register("email")}
            />
            {form.formState.errors.email ? (
              <p id="invite-email-error" role="alert" className="text-xs text-destructive">
                {form.formState.errors.email.message}
              </p>
            ) : null}
          </div>

          <div className="space-y-2">
            <Label htmlFor="invite-role">Assigned role</Label>
            <Select
              defaultValue="sales"
              disabled={mutation.isPending || roles.length === 0}
              value={form.watch("role")}
              onValueChange={(v) => form.setValue("role", v)}
            >
              <SelectTrigger id="invite-role">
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
          {form.formState.errors.root?.message && (
            <p role="alert" className="text-sm text-destructive">
              {form.formState.errors.root.message}
            </p>
          )}
        </form>

        <DialogFooter className="gap-2">
          <Button variant="outline" disabled={mutation.isPending} onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="invite-form"
            className="min-h-11"
            disabled={mutation.isPending || roles.length === 0}
          >
            {mutation.isPending && <LoadingSpinner />}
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
  onCloseAutoFocus,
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
  onCloseAutoFocus: (event: Event) => void;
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
      <DialogContent className="sm:max-w-md" onCloseAutoFocus={onCloseAutoFocus}>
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
