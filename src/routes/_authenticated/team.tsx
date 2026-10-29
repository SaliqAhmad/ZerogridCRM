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
  resendInvite,
  revokeInvite,
  updateMemberRole,
  type Member,
} from "@/lib/team.functions";
import { listRoles, type RoleWithCount } from "@/lib/roles.functions";
import { setUserProposalAccess } from "@/lib/proposals.functions";
import { memberInviteSchema } from "@/lib/schemas";
import { useWorkspace, PageHeader, ListSkeleton } from "@/components/app/workspace";
import { formatDate } from "@/lib/active-org";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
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

function TeamPage() {
  const { activeOrg, isAdmin, hasPermission, session } = useWorkspace();
  const queryClient = useQueryClient();

  const canInvite = isAdmin || hasPermission("team.invite");
  const canManageRoles = isAdmin || hasPermission("team.manage_roles");
  const canPerformActions = canInvite || canManageRoles;

  const fetchMembers = useServerFn(listMembers);
  const fetchRoles = useServerFn(listRoles);
  const setRole = useServerFn(updateMemberRole);
  const kick = useServerFn(removeMember);
  const revoke = useServerFn(revokeInvite);
  const resend = useServerFn(resendInvite);
  const setProposalAccess = useServerFn(setUserProposalAccess);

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
    staleTime: 60_000,
    placeholderData: (prev) => prev,
  });

  const { data: roles } = useQuery({
    queryKey: ["roles", activeOrg.org_id],
    queryFn: () => fetchRoles({ data: { orgId: activeOrg.org_id } }),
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
    onSuccess: () => {
      toast.success("Proposal generation permission updated");
      queryClient.invalidateQueries({ queryKey: ["members", activeOrg.org_id] });
    },
    onError: (e: Error) => toast.error(e.message || "Could not update proposal access"),
  });

  const roleMutation = useMutation({
    mutationFn: (input: { memberUserId: string; role: string }) =>
      setRole({ data: { orgId: activeOrg.org_id, ...input } }),
    onSuccess: () => {
      toast.success("Role updated successfully");
      queryClient.invalidateQueries({ queryKey: ["members", activeOrg.org_id] });
      queryClient.invalidateQueries({ queryKey: ["roles", activeOrg.org_id] });
    },
    onError: (e: Error) => toast.error(e.message || "Could not update role"),
  });

  const resendMutation = useMutation({
    mutationFn: (member: Member) =>
      resend({
        data: {
          orgId: activeOrg.org_id,
          memberUserId: member.user_id,
          origin: window.location.origin,
        },
      }),
    onSuccess: (result, member) => {
      if (result.emailSent) {
        toast.success("Invitation email dispatched!");
      } else {
        toast.warning("Supabase email rate limit reached (3/hr). Use direct link below.");
      }
      setLinkModalData({
        email: member.email,
        link: result.inviteLink,
        title: "Invitation Link Ready",
        emailSent: result.emailSent,
        emailMessage: result.emailMessage,
      });
    },
    onError: (e: Error) => toast.error(e.message || "Could not resend invite"),
  });

  const revokeMutation = useMutation({
    mutationFn: (memberUserId: string) =>
      revoke({ data: { orgId: activeOrg.org_id, memberUserId } }),
    onSuccess: () => {
      toast.success("Invitation revoked");
      queryClient.invalidateQueries({ queryKey: ["members", activeOrg.org_id] });
      queryClient.invalidateQueries({ queryKey: ["roles", activeOrg.org_id] });
    },
    onError: (e: Error) => toast.error(e.message || "Could not revoke invite"),
  });

  const removeMutation = useMutation({
    mutationFn: (memberUserId: string) =>
      kick({ data: { orgId: activeOrg.org_id, memberUserId } }),
    onSuccess: () => {
      toast.success("Member removed");
      queryClient.invalidateQueries({ queryKey: ["members", activeOrg.org_id] });
      queryClient.invalidateQueries({ queryKey: ["roles", activeOrg.org_id] });
    },
    onError: (e: Error) => toast.error(e.message || "Could not remove member"),
  });

  return (
    <>
      <PageHeader
        title="Team"
        description={`Team members and access permissions for ${activeOrg.name}`}
        action={
          canInvite && roles ? (
            <InviteDialog
              orgId={activeOrg.org_id}
              roles={roles}
              onInviteSuccess={(email, link, emailSent, emailMessage) => {
                setLinkModalData({
                  email,
                  link,
                  title: emailSent ? "Team Member Invited" : "Invitation Link Ready",
                  emailSent,
                  emailMessage,
                });
              }}
            />
          ) : undefined
        }
      />
      <div className="p-4 md:p-8 space-y-6">
        {membersLoading || !members ? (
          <ListSkeleton rows={4} />
        ) : (
          <div className="overflow-hidden rounded-lg border border-border bg-card shadow-sm">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Member</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Proposal Tool</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Joined / Invited</TableHead>
                  {canPerformActions ? <TableHead className="text-right">Actions</TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {members.map((member) => (
                  <TableRow key={member.id} className="hover:bg-muted/40">
                    <TableCell className="font-medium">
                      <div className="flex items-center gap-2">
                        <span>{member.full_name ?? member.email.split("@")[0]}</span>
                        {member.is_owner ? (
                          <Badge variant="secondary" className="text-xs">
                            Owner
                          </Badge>
                        ) : null}
                      </div>
                    </TableCell>

                    <TableCell className="text-muted-foreground">{member.email}</TableCell>

                    <TableCell>
                      {canManageRoles && !member.is_owner && roles ? (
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
                            {roles.map((r) => (
                              <SelectItem key={r.id} value={r.id} className="text-xs">
                                <span className="font-medium">{r.name}</span>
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

                    <TableCell>
                      <button
                        type="button"
                        disabled={!canManageRoles || member.is_owner || proposalAccessMutation.isPending}
                        onClick={() => {
                          proposalAccessMutation.mutate({
                            targetUserId: member.user_id,
                            allowed: !member.can_generate_proposals,
                          });
                        }}
                        className={canManageRoles && !member.is_owner ? "cursor-pointer" : "cursor-default opacity-80"}
                        title={
                          canManageRoles && !member.is_owner
                            ? `Click to ${member.can_generate_proposals ? "revoke" : "grant"} proposal generation access`
                            : undefined
                        }
                      >
                        {member.can_generate_proposals ? (
                          <Badge
                            variant="outline"
                            className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20 text-xs gap-1"
                          >
                            <Check className="h-3 w-3" />
                            Enabled
                          </Badge>
                        ) : (
                          <Badge
                            variant="outline"
                            className="bg-muted text-muted-foreground border-border text-xs"
                          >
                            Disabled
                          </Badge>
                        )}
                      </button>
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
                        : `Sent ${formatDate(member.invited_at)}`}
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
                                Resend
                              </Button>

                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-8 text-xs text-destructive hover:text-destructive hover:bg-destructive/10 gap-1"
                                disabled={revokeMutation.isPending}
                                onClick={() => {
                                  if (confirm(`Revoke invitation for ${member.email}?`)) {
                                    revokeMutation.mutate(member.user_id);
                                  }
                                }}
                              >
                                <XCircle className="h-3 w-3" />
                                Revoke
                              </Button>
                            </>
                          ) : null}

                          {member.is_owner || member.user_id === session.userId || !canManageRoles ? null : (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 text-xs text-muted-foreground hover:text-destructive"
                              disabled={removeMutation.isPending}
                              onClick={() => {
                                if (
                                  confirm(
                                    `Are you sure you want to remove ${member.full_name || member.email} from ${activeOrg.name}?`,
                                  )
                                ) {
                                  removeMutation.mutate(member.user_id);
                                }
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
      </div>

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

  const form = useForm<InviteValues>({
    resolver: zodResolver(memberInviteSchema) as never,
    defaultValues: { email: "", full_name: "", role: "sales" },
  });

  const selectedRoleId = form.watch("role");
  const selectedRole = roles.find((r) => r.id === selectedRoleId) || roles[0];

  const mutation = useMutation({
    mutationFn: (values: InviteValues) =>
      invite({ data: { orgId, member: values, origin: window.location.origin } }),
    onSuccess: (result, values) => {
      if (result.emailSent) {
        toast.success("Invitation created and email sent!");
      } else {
        toast.warning("Invitation created. Supabase email limit reached; link ready.");
      }
      setOpen(false);
      const email = values.email;
      form.reset({ email: "", full_name: "", role: "sales" });
      queryClient.invalidateQueries({ queryKey: ["members", orgId] });
      queryClient.invalidateQueries({ queryKey: ["roles", orgId] });
      onInviteSuccess(email, result.inviteLink, result.emailSent, result.emailMessage);
    },
    onError: (e: Error) => toast.error(e.message || "Could not send the invite"),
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
            <Input
              id="full_name"
              placeholder="e.g. Alex Morgan"
              {...form.register("full_name")}
            />
            {form.formState.errors.full_name ? (
              <p className="text-xs text-destructive">
                {form.formState.errors.full_name.message}
              </p>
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
          <Button type="submit" form="invite-form" disabled={mutation.isPending}>
            {mutation.isPending ? "Sending invitation…" : "Send Invite"}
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
    navigator.clipboard.writeText(data.link);
    setCopied(true);
    toast.success("Invite link copied to clipboard");
    setTimeout(() => setCopied(false), 2500);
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
                <span>Supabase Email Limit Reached (3 emails/hour)</span>
              </div>
              <p className="text-[11px] leading-relaxed text-amber-800/90 dark:text-amber-300/90">
                Supabase limits its built-in email service to 3 emails per hour. The invitation is created and you can copy the direct activation link below to share with your teammate right now.
              </p>
            </div>
          )}

          {data.link ? (
            <div className="space-y-2">
              <Label className="text-xs text-muted-foreground">
                Direct Invitation Link (share directly or copy):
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
                The invitee can open this link to set their password and immediately join your
                workspace.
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
