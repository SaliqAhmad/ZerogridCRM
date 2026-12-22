import { formatBusinessTimestamp } from "@/lib/crm-time";
import { ProfileAvatar } from "@/components/app/profile-avatar";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { listAuditLog, type AuditEntry } from "@/lib/settings.functions";
import { ListSkeleton } from "@/components/app/workspace";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const ACTION_LABELS: Record<string, string> = {
  "organization.created": "Organization created",
  "organization.status_changed": "Organization status changed",
  "member.invited": "Member added",
  "member.removed": "Member removed",
  "member.role_changed": "Member role changed",
  "api_key.created": "API key created",
  "api_key.revoked": "API key revoked",
  "lead.status_changed": "Lead status changed",
};

function describe(e: AuditEntry): string {
  const m = e.metadata;
  const label = ACTION_LABELS[e.action] ?? e.action;
  if (m["from"] !== undefined && m["to"] !== undefined)
    return `${label}: ${String(m["from"])} → ${String(m["to"])}`;
  if (m["name"]) return `${label}: ${String(m["name"])}`;
  if (m["role"]) return `${label} as ${String(m["role"])}`;
  return label;
}

export function AuditLog({ orgId }: { orgId: string }) {
  const [page, setPage] = useState(1);
  const fetchLog = useServerFn(listAuditLog);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["audit", orgId, page],
    queryFn: () => fetchLog({ data: { orgId, page } }),
  });

  return (
    <Card>
      <CardHeader className="max-sm:p-3">
        <CardTitle className="text-base">Audit log</CardTitle>
        <CardDescription>Security, team, API key and lead status changes.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 max-sm:space-y-3 max-sm:px-3 max-sm:pb-3">
        {isError && !data ? (
          <p role="alert">
            Could not load the audit log.{" "}
            <Button variant="outline" onClick={() => void refetch()}>
              Retry
            </Button>
          </p>
        ) : isLoading || !data ? (
          <ListSkeleton rows={4} />
        ) : data.entries.length === 0 ? (
          <p className="text-sm text-muted-foreground">No changes recorded yet.</p>
        ) : (
          <ul className="divide-y divide-border">
            {data.entries.map((e) => (
              <li
                key={e.id}
                className="flex items-start justify-between gap-4 py-2.5 text-sm max-sm:grid max-sm:gap-1 max-sm:py-3 max-sm:[overflow-wrap:anywhere]"
              >
                <span className="max-sm:font-medium">
                  {describe(e)}
                  <span className="ml-2 inline-flex items-center gap-1 align-middle text-xs text-muted-foreground max-sm:mt-1 max-sm:ml-0 max-sm:flex max-sm:font-normal">
                    <ProfileAvatar name={e.actor} path={e.avatarPath} className="size-4 text-xs" />{" "}
                    by {e.actor}
                  </span>
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {formatBusinessTimestamp(e.created_at)}
                </span>
              </li>
            ))}
          </ul>
        )}
        <div className="flex gap-2 max-sm:items-center max-sm:justify-between">
          <span
            className="hidden max-sm:inline text-xs font-medium text-muted-foreground"
            aria-live="polite"
          >
            Page {page}
          </span>
          <Button
            variant="outline"
            size="sm"
            className="max-sm:min-h-11"
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
          >
            Newer
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="max-sm:min-h-11"
            disabled={!data?.hasMore}
            onClick={() => setPage((p) => p + 1)}
          >
            Older
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
