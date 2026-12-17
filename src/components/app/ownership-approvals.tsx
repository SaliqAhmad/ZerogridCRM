import { formatBusinessDate } from "@/lib/crm-time";
import { userErrorMessage } from "@/lib/user-error";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import type { Member } from "@/lib/team.functions";
import {
  getOwnershipRequests,
  requestOwnershipStepdown,
  respondOwnershipStepdown,
} from "@/lib/coownership.functions";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogAction,
  AlertDialogCancel,
} from "@/components/ui/alert-dialog";

export function OwnershipApprovals({
  orgId,
  userId,
  members,
}: {
  orgId: string;
  userId: string;
  members: Member[];
}) {
  const load = useServerFn(getOwnershipRequests);
  const request = useServerFn(requestOwnershipStepdown);
  const respond = useServerFn(respondOwnershipStepdown);
  const client = useQueryClient();
  const [confirm, setConfirm] = useState<
    { kind: "request"; userId: string } | { kind: "approve"; requestId: string } | null
  >(null);
  const query = useQuery({
    queryKey: ["ownership-requests", orgId, userId],
    queryFn: () => load({ data: { orgId } }),
    retry: false,
    refetchInterval: 30_000,
  });
  const mutation = useMutation({
    mutationFn: (
      action:
        | { kind: "request"; userId: string }
        | { kind: "approve" | "decline" | "cancel"; requestId: string },
    ) =>
      action.kind === "request"
        ? request({ data: { orgId, targetUserId: action.userId } })
        : respond({ data: { orgId, requestId: action.requestId, decision: action.kind } }),
    onSuccess: async (_result, action) => {
      setConfirm(null);
      toast.success(
        action.kind === "request"
          ? "Approval requested from the co-owner."
          : "Ownership request updated.",
      );
      await Promise.all([
        client.invalidateQueries({ queryKey: ["ownership-requests", orgId] }),
        client.invalidateQueries({ queryKey: ["members", orgId] }),
        client.invalidateQueries({ queryKey: ["roles", orgId] }),
        client.invalidateQueries({ queryKey: ["session-summary"] }),
      ]);
    },
    onError: (error) => {
      toast.error(userErrorMessage(error, "We couldn’t save the ownership change. Try again."));
      void query.refetch();
    },
  });
  const name = (id: string) =>
    members.find((member) => member.user_id === id)?.full_name ||
    members.find((member) => member.user_id === id)?.email ||
    "Co-owner";
  return (
    <section aria-label="Ownership approvals" className="space-y-3 rounded-xl border bg-card p-4">
      <h2 className="font-semibold">Ownership approvals</h2>
      <p className="text-sm text-muted-foreground">
        Each co-owner must approve stepping down. The workspace must keep at least one co-owner.
      </p>
      {query.isPending ? (
        <p role="status" className="text-sm">
          Checking ownership requests…
        </p>
      ) : query.isError ? (
        <div className="space-y-2">
          <p role="alert" className="text-sm text-destructive">
            {userErrorMessage(query.error, "We couldn’t load ownership requests. Try again.")}
          </p>
          <Button
            variant="outline"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            Retry
          </Button>
        </div>
      ) : query.data?.unavailable ? (
        <p className="text-sm text-muted-foreground">
          Ownership approvals are unavailable. Contact your administrator.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {members
              .filter((member) => member.is_owner && member.user_id !== userId)
              .map((member) => (
                <Button
                  key={member.user_id}
                  variant="outline"
                  size="sm"
                  disabled={
                    mutation.isPending ||
                    query.isFetching ||
                    query.data?.requests.some((item) => item.target_user_id === member.user_id)
                  }
                  onClick={() => setConfirm({ kind: "request", userId: member.user_id })}
                >
                  Request {name(member.user_id)} to step down
                </Button>
              ))}
          </div>
          {query.data?.requests.map((item) => (
            <article
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-sm"
            >
              <p>
                {name(item.requested_by)} requested that {name(item.target_user_id)} become an
                Admin.
                <span className="block text-xs text-muted-foreground">
                  Approval expires {formatBusinessDate(item.expires_at)}.
                </span>
              </p>
              <div className="flex flex-wrap gap-2">
                {item.target_user_id === userId && (
                  <>
                    <Button
                      size="sm"
                      disabled={mutation.isPending}
                      onClick={() => setConfirm({ kind: "approve", requestId: item.id })}
                    >
                      Review and approve
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={mutation.isPending}
                      onClick={() => mutation.mutate({ kind: "decline", requestId: item.id })}
                    >
                      Decline
                    </Button>
                  </>
                )}
                {item.requested_by === userId && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={mutation.isPending}
                    onClick={() => mutation.mutate({ kind: "cancel", requestId: item.id })}
                  >
                    Cancel request
                  </Button>
                )}
              </div>
            </article>
          ))}
        </>
      )}
      <AlertDialog
        open={Boolean(confirm)}
        onOpenChange={(open) => !open && !mutation.isPending && setConfirm(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirm?.kind === "request"
                ? "Request ownership step-down?"
                : "Step down as co-owner?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirm?.kind === "request"
                ? `${name(confirm.userId)} must approve this request before becoming an Admin.`
                : "Approving changes your role to Admin and ends your ownership and Super Admin access. Team removal can then use the normal work-transfer process."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {mutation.error && (
            <p role="alert" className="text-sm text-destructive">
              {userErrorMessage(
                mutation.error,
                "We couldn’t resolve the ownership request. Try again.",
              )}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={mutation.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={mutation.isPending}
              onClick={(event) => {
                event.preventDefault();
                if (confirm) mutation.mutate(confirm);
              }}
            >
              {mutation.isPending
                ? "Updating…"
                : confirm?.kind === "request"
                  ? "Send approval request"
                  : "Approve and become Admin"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
