import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { syncDoorVisit, type FieldSummary } from "@/lib/canvassing.functions";
import {
  appendVisit,
  outbox,
  scopeKey,
  settleVisit,
  visitCaptureTime,
  type Visit,
} from "@/lib/visit-outbox";

export async function refreshVisits(client: QueryClient, orgId: string) {
  await Promise.all(
    [
      "territories",
      "field-summary",
      "household-outreach",
      "property-assignments",
      "parcel-list-summary",
      "property-prospects",
      "sales-performance",
      "sales-households",
      "tasks",
      "task-count",
      "workspace-notifications",
      "lead",
    ].map((name) => client.invalidateQueries({ queryKey: [name, orgId] })),
  );
}
export const VisitContext = createContext<ReturnType<typeof useWorkspaceVisitSync> | null>(null);
export function useVisitSync() {
  const value = useContext(VisitContext);
  if (!value) throw new Error("Workspace required");
  return value;
}
export function useWorkspaceVisitSync(orgId: string, actorId: string) {
  const scope = useMemo(() => ({ orgId, actorId }), [orgId, actorId]);
  const client = useQueryClient();
  const send = useServerFn(syncDoorVisit);
  const [rows, setRows] = useState<Visit[]>([]);
  const [busy, setBusy] = useState(false);
  const [online, setOnline] = useState(true);
  const [notice, setNotice] = useState("");
  const [storage, setStorage] = useState<"loading" | "ready" | "failed">("loading");
  const channel = useRef<BroadcastChannel | null>(null);
  const running = useRef(false);
  const again = useRef(false);
  const mounted = useRef(false);
  const update = useCallback(
    async (change?: (rows: Visit[]) => Visit[]) => {
      try {
        const items = await outbox(scope, change);
        if (mounted.current) {
          setStorage("ready");
          setRows(items);
          if (change) channel.current?.postMessage("refresh");
        }
        return items;
      } catch (e) {
        if (e instanceof Error && !(e instanceof DOMException) && typeof indexedDB !== "undefined")
          throw e;
        setStorage("failed");
        throw new Error("Cannot access this browser’s visit storage.");
      }
    },
    [scope],
  );
  const sync = useCallback(async () => {
    if (running.current) {
      again.current = true;
      return;
    }
    running.current = true;
    async function drain() {
      do {
        again.current = false;
        const items = await update();
        if (!navigator.onLine || !mounted.current) return;
        setNotice("");
        const settled = new Map<string, Parameters<typeof settleVisit>[2]>();
        try {
          for (const item of items) {
            if (item.reason || !mounted.current || !navigator.onLine) continue;
            setBusy(true);
            const result = await send({ data: item, signal: AbortSignal.timeout(20000) });
            if (result === "migration") {
              setNotice("Sync requires database update 0063.");
              return;
            }
            if (!mounted.current) return;
            if (result !== "saved")
              toast.warning("A door visit needs review in Property Explorer.");
            settled.set(item.request, result);
            // Refresh in small batches, including partial progress on disconnection.
            if (settled.size === 10) {
              again.current = true;
              break;
            }
          }
        } finally {
          if (settled.size && mounted.current) {
            // A failed summary refresh must not expose a newly blocked property.
            client.setQueryData<FieldSummary | null>(
              ["field-summary", orgId, actorId],
              (summary) => {
                if (!summary) return summary;
                const blocked = items
                  .filter(
                    (v) =>
                      settled.get(v.request) === "blocked" ||
                      (v.action === "block" && settled.get(v.request) === "saved"),
                  )
                  .map((v) => v.key);
                return blocked.length
                  ? { ...summary, blocked: [...new Set([...summary.blocked, ...blocked])] }
                  : summary;
              },
            );
            await refreshVisits(client, orgId);
            await update((rows) => {
              for (const [request, result] of settled) rows = settleVisit(rows, request, result);
              return rows;
            });
          }
        }
      } while (again.current && mounted.current);
    }
    try {
      if (navigator.locks) await navigator.locks.request("visits/" + scopeKey(scope), drain);
      else await drain();
    } catch {
      setNotice("Sync interrupted. Check your connection and sign-in. Retrying automatically.");
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, [scope, send, update, client, orgId, actorId]);
  useEffect(() => {
    mounted.current = true;
    const wake = () => {
      setOnline(navigator.onLine);
      void sync();
    };
    if (typeof BroadcastChannel !== "undefined") {
      const bus = new BroadcastChannel("visits/" + scopeKey(scope));
      channel.current = bus;
      bus.onmessage = () => {
        void update().catch(() => {});
        void refreshVisits(client, orgId);
      };
    }
    wake();
    window.addEventListener("online", wake);
    window.addEventListener("offline", wake);
    window.addEventListener("focus", wake);
    return () => {
      mounted.current = false;
      channel.current?.close();
      channel.current = null;
      window.removeEventListener("online", wake);
      window.removeEventListener("offline", wake);
      window.removeEventListener("focus", wake);
    };
  }, [scope, sync, update, client, orgId]);
  useEffect(() => {
    if (!online || !rows.some((r) => !r.reason)) return;
    const timer = window.setInterval(() => void sync(), 30000);
    return () => window.clearInterval(timer);
  }, [online, rows, sync]);
  return {
    rows,
    busy,
    online,
    storage,
    notice,
    sync,
    async enqueue(
      input: Omit<Visit, "actorId" | "orgId" | "captured" | "reason">,
      observedUpdate?: string,
    ) {
      const visit = { ...input, ...scope, captured: visitCaptureTime(observedUpdate) };
      await update((rows) => appendVisit(rows, visit));
      void sync();
    },
    async review(request: string, discard: boolean) {
      try {
        await update((rows) =>
          rows.flatMap((v) =>
            v.request !== request || !v.reason ? [v] : discard ? [] : [{ ...v, reason: undefined }],
          ),
        );
        if (!discard) void sync();
      } catch {
        toast.error("Could not update this visit on your device.");
      }
    },
  };
}
