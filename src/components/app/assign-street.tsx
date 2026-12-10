import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { CircleAlert, MapPin, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { previewStreetAssignment, assignStreetHouseholds } from "@/lib/household-sales.functions";
import type { StreetRequest } from "@/lib/street-assignment.server";
import { useWorkspace } from "./workspace";
import { SalesTeamPicker } from "./sales-team-picker";
import { useRefreshSales } from "./use-sales-refresh";
import { cn } from "@/lib/utils";
import { PendingLabel, PreLeadLoading } from "./prelead-feedback";

function previewError(error: Error) {
  if (/timeout|timed out|deadline/i.test(`${error.name} ${error.message}`))
    return "The street data took too long to load. Try again, or assign individual households if it keeps timing out.";
  if (/failed to fetch|network error|load failed/i.test(error.message))
    return "The connection dropped while loading the street. Check your connection and try again.";
  return error.message;
}

export function AssignStreet({
  className,
  prefetch = false,
  ...source
}: StreetRequest & { className?: string; prefetch?: boolean }) {
  const { activeOrg, isAdmin } = useWorkspace();
  const fromMap = "objectId" in source;
  const title = useRef<HTMLHeadingElement>(null);
  const client = useQueryClient();
  const [open, setOpen] = useState(false),
    [owners, setOwners] = useState<string[]>([]);
  const [slowPreview, setSlowPreview] = useState(false);
  const previewFn = useServerFn(previewStreetAssignment),
    assign = useServerFn(assignStreetHouseholds);
  const request = { ...source, orgId: activeOrg.org_id };
  const previewKey = ["street-assignment", request.orgId, source] as const;
  const preview = useQuery({
    queryKey: previewKey,
    queryFn: ({ signal }) =>
      previewFn({ data: request, signal: AbortSignal.any([signal, AbortSignal.timeout(32_000)]) }),
    enabled: (open || prefetch) && isAdmin,
    staleTime: 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  useEffect(() => {
    setSlowPreview(false);
    if (!open || !preview.isFetching) return;
    const timer = window.setTimeout(() => setSlowPreview(true), 8_000);
    return () => window.clearTimeout(timer);
  }, [open, preview.isFetching]);
  const refresh = useRefreshSales();
  const mutation = useMutation({
    mutationFn: async () => {
      const result = await assign({
        data: { ...request, owners, fingerprint: preview.data!.fingerprint },
      });
      return { result, orgId: request.orgId };
    },
    onSuccess: ({ result, orgId }) => {
      refresh(orgId);
      setOpen(false);
      toast.success(`${result.count} households assigned.`);
    },
  });
  const refreshPreview = () => {
    title.current?.focus();
    mutation.reset();
    setOwners([]);
    void preview.refetch();
  };
  if (!isAdmin) return null;
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (mutation.isPending) return;
        if (value) {
          setOwners([]);
          mutation.reset();
        } else if (!prefetch && preview.isFetching) {
          void client.cancelQueries({ queryKey: previewKey, exact: true });
        }
        setOpen(value);
      }}
    >
      <DialogTrigger asChild>
        <Button
          size="sm"
          variant="outline"
          className={cn(fromMap ? "h-9 min-h-9 px-2.5 text-xs" : undefined, className)}
        >
          <Users className="size-3.5 shrink-0" aria-hidden="true" />
          Assign street
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle ref={title} tabIndex={-1}>
            Assign street households
          </DialogTitle>
          <DialogDescription>
            {fromMap
              ? "Review households across the selected parcel’s street in this town, including those outside the current map view."
              : "Review the street and choose who will own its households."}
          </DialogDescription>
        </DialogHeader>
        {preview.isFetching || preview.fetchStatus === "paused" || preview.isPending ? (
          <PreLeadLoading
            title="Loading street households…"
            detail={
              slowPreview
                ? "The map service is taking longer than usual. You can close this dialog and keep working."
                : "Checking map records and current assignments before you choose who will own them."
            }
            paused={preview.fetchStatus === "paused"}
          />
        ) : preview.isError ? (
          <div className="space-y-3 rounded-xl border border-destructive/30 p-4 text-sm">
            <div role="alert" className="flex items-start gap-3">
              <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
              <div>
                <p className="font-semibold">Could not load the street preview</p>
                <p className="mt-1 text-muted-foreground">{previewError(preview.error)}</p>
              </div>
            </div>
            <Button variant="outline" onClick={refreshPreview}>
              Try again
            </Button>
          </div>
        ) : (
          preview.data && (
            <>
              <div role="status" aria-atomic="true" className="rounded-lg bg-muted/50 p-3">
                <p className="font-medium">{preview.data.label}</p>
                <p className="mt-1 text-sm">
                  <strong>{preview.data.count}</strong> households available ·{" "}
                  {preview.data.assigned} currently assigned
                </p>
              </div>
              {!!(
                preview.data.unitReview ||
                preview.data.converted ||
                preview.data.ambiguous ||
                preview.data.archived
              ) && (
                <p className="text-xs text-muted-foreground">
                  Excluded: {preview.data.unitReview} multifamily properties need unit details,{" "}
                  {preview.data.converted} households are already Leads, {preview.data.ambiguous}{" "}
                  have conflicting records, {preview.data.archived} are archived.
                </p>
              )}
              {!!preview.data.count && (
                <>
                  <SalesTeamPicker
                    owners={owners}
                    onChange={setOwners}
                    count={preview.data.count}
                    disabled={mutation.isPending}
                  />
                  <details className="text-sm">
                    <summary className="cursor-pointer">
                      Preview households{preview.data.count > 10 ? " (first 10)" : ""}
                    </summary>
                    <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                      {preview.data.sample.map((item, index) => (
                        <li key={index}>
                          {item.address}
                          {item.unit !== "single"
                            ? ` · ${item.unit.replace("unit:", "Unit ")}`
                            : ""}
                        </li>
                      ))}
                    </ul>
                  </details>
                  {preview.data.assigned > 0 && (
                    <p className="text-xs text-muted-foreground">
                      Confirming replaces the current owner of included households. Households
                      already in Leads remain unchanged.
                    </p>
                  )}
                  {mutation.isPending && (
                    <p
                      role="status"
                      className={mutation.isPaused ? "text-sm text-muted-foreground" : "sr-only"}
                    >
                      {mutation.isPaused
                        ? "Waiting for a connection…"
                        : "Saving street assignments…"}
                    </p>
                  )}
                  {mutation.isError ? (
                    <div className="space-y-3 rounded-xl border border-destructive/30 p-4 text-sm">
                      <div role="alert">
                        <p className="font-semibold">Assignment could not be confirmed</p>
                        <p className="mt-1 text-muted-foreground">
                          Refresh the preview to check the current owners before trying again.
                        </p>
                      </div>
                      <Button variant="outline" onClick={refreshPreview}>
                        Refresh preview
                      </Button>
                    </div>
                  ) : (
                    <Button
                      disabled={!owners.length || mutation.isPending}
                      onClick={() => mutation.mutate()}
                    >
                      <PendingLabel pending={mutation.isPending} label="Assigning street…">
                        Assign {preview.data.count} households
                      </PendingLabel>
                    </Button>
                  )}
                </>
              )}
              {!preview.data.count && (
                <div className="flex gap-3 rounded-xl border border-dashed p-4 text-sm">
                  <MapPin
                    className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="font-semibold">No households available to assign</p>
                    <p className="mt-1 text-muted-foreground">
                      Select an individual property to review its unit details or existing Lead.
                    </p>
                  </div>
                </div>
              )}
            </>
          )
        )}
      </DialogContent>
    </Dialog>
  );
}
