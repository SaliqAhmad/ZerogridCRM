import { lazy, Suspense, useEffect, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Headset, LockKeyhole, X } from "lucide-react";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { inboxView, supportOpenEvent, type SupportView } from "@/lib/support-navigation";
import { getSupportUnread } from "@/lib/workspace-notifications.functions";
import { countLabel } from "@/lib/count-label";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

const SupportInbox = lazy(() => import("./support-inbox"));

export function SupportChat({
  orgId,
  userId,
  panelHost,
}: {
  orgId: string;
  userId: string;
  panelHost: HTMLDivElement | null;
}) {
  const [open, setOpen] = useState(false);
  const [docked, setDocked] = useState(false);
  const [view, setView] = useState(inboxView);
  const fetchUnread = useServerFn(getSupportUnread);
  const unreadQuery = useQuery({
    queryKey: ["workspace-notifications", orgId, userId, "support-unread"],
    queryFn: () => fetchUnread({ data: { orgId } }),
    refetchInterval: 30_000,
    retry: false,
  });
  const unread = unreadQuery.data?.unread ?? 0;
  const launcherLabel = unread
    ? `Support, ${unread} unread ${countLabel(unread, "conversation")}`
    : "Support";
  const updateView = (changes: Partial<SupportView>) =>
    setView((current) => ({ ...current, ...changes }));
  useEffect(() => {
    const viewport = window.matchMedia("(min-width: 1024px)");
    const updatePlacement = () => setDocked(viewport.matches);
    updatePlacement();
    viewport.addEventListener("change", updatePlacement);
    return () => viewport.removeEventListener("change", updatePlacement);
  }, []);
  useEffect(() => {
    const openThread = (event: Event) => {
      const detail = (event as CustomEvent<{ orgId: string; threadId: string }>).detail;
      if (detail.orgId !== orgId) return;
      setView((current) =>
        current.selected === detail.threadId
          ? current
          : { ...inboxView, selected: detail.threadId },
      );
      setOpen(true);
    };
    window.addEventListener(supportOpenEvent, openThread);
    return () => window.removeEventListener(supportOpenEvent, openThread);
  }, [orgId]);
  return (
    <Dialog modal={!docked} open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          data-workspace-support-trigger
          aria-label={launcherLabel}
          title={launcherLabel}
          className="relative size-11 shrink-0 border-primary/15 bg-brand-soft p-0 text-foreground shadow-none hover:bg-brand-soft/75 lg:w-auto lg:px-3"
        >
          <Headset aria-hidden="true" />
          <span className="sr-only lg:not-sr-only">Support</span>
          {unread > 0 && (
            <span
              aria-hidden="true"
              className="absolute -top-1 -right-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-card bg-destructive px-0.5 text-[10px] leading-none font-semibold text-white tabular-nums"
            >
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </Button>
      </DialogTrigger>
      {panelHost && (
        <DialogPrimitive.Portal container={panelHost}>
          <DialogPrimitive.Content
            onInteractOutside={(event) => event.preventDefault()}
            className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-card text-card-foreground outline-none"
          >
            <DialogHeader className="relative shrink-0 flex-row items-center gap-2.5 space-y-0 border-b bg-muted/30 px-3 py-2.5 pr-14">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-soft text-foreground">
                <Headset className="size-4" aria-hidden="true" />
              </span>
              <div className="space-y-1">
                <DialogTitle>Support</DialogTitle>
                <DialogDescription className="flex items-center gap-1 text-xs">
                  <LockKeyhole className="size-3" aria-hidden="true" /> Private workspace support
                </DialogDescription>
              </div>
              <DialogPrimitive.Close asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="absolute top-2 right-2 border border-border bg-card"
                  aria-label="Close Support"
                >
                  <X aria-hidden="true" />
                </Button>
              </DialogPrimitive.Close>
            </DialogHeader>
            <Suspense
              fallback={
                <p
                  role="status"
                  className="flex items-center gap-2 px-4 py-3 text-sm text-muted-foreground"
                >
                  <LoadingSpinner /> Loading conversations…
                </p>
              }
            >
              <SupportInbox
                orgId={orgId}
                userId={userId}
                open={open}
                view={view}
                updateView={updateView}
              />
            </Suspense>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      )}
    </Dialog>
  );
}
