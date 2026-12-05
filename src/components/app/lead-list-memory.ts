import { useLocation, useRouter } from "@tanstack/react-router";
import { useCallback, useLayoutEffect, useRef, useState, type MouseEvent } from "react";

type ListKind = "inquiries" | "leads";
type Origin = { list: ListKind; scope: string; entry: string; index: number };

declare module "@tanstack/history" {
  interface HistoryState {
    leadListOrigin?: Origin;
  }
}

type Snapshot<T> = { filters: T; scrollTop: number; rows: string[]; rowOffset?: number };
const storageKey = "crm:lead-list-history";
const memory = new Map<string, Snapshot<unknown>>();

function read<T>(key: string): Snapshot<T> | undefined {
  if (memory.has(key)) return memory.get(key) as Snapshot<T>;
  try {
    return JSON.parse(sessionStorage.getItem(storageKey) ?? "{}")[key] as Snapshot<T> | undefined;
  } catch {
    return undefined;
  }
}

function write<T>(key: string, snapshot: Snapshot<T>) {
  memory.delete(key);
  memory.set(key, snapshot);
  if (memory.size > 16) memory.delete(memory.keys().next().value!);
  try {
    const entries = JSON.parse(sessionStorage.getItem(storageKey) ?? "{}");
    delete entries[key];
    entries[key] = snapshot;
    sessionStorage.setItem(
      storageKey,
      JSON.stringify(Object.fromEntries(Object.entries(entries).slice(-16))),
    );
  } catch {
    // Keep in-memory restoration available when session storage is blocked.
  }
}

export function useLeadListMemory<T>(list: ListKind, scope: string, defaults: T) {
  const router = useRouter();
  const location = useLocation();
  const entry = location.state.__TSR_key;
  const origin: Origin | undefined = entry
    ? { list, scope, entry, index: location.state.__TSR_index }
    : undefined;
  const key = origin ? [list, scope, entry].join(":") : "";
  const [filters, setFilters] = useState(defaults);
  const [pending, setPending] = useState<Snapshot<T>>();
  const activeRow = useRef<string | undefined>(undefined);
  const filtersRef = useRef(filters);
  const defaultsRef = useRef(defaults);
  const scopeRef = useRef(scope);
  useLayoutEffect(() => {
    filtersRef.current = filters;
    defaultsRef.current = defaults;
  });
  useLayoutEffect(() => {
    if (!key) return;
    const saved = read<T>(key);
    if (saved) setFilters(saved.filters);
    else if (scopeRef.current !== scope) setFilters(defaultsRef.current);
    scopeRef.current = scope;
    setPending(saved);
    return router.subscribe("onBeforeLoad", (event) => {
      if (
        event.fromLocation?.state.__TSR_key !== entry ||
        (!event.pathChanged && !(list === "inquiries" && event.hrefChanged && !event.hashChanged))
      )
        return;
      const main = document.getElementById("workspace-content");
      const rows = Array.from(main?.querySelectorAll<HTMLElement>("[data-crm-list-row]") ?? []);
      const index = rows.findIndex((row) => row.dataset["crmListRow"] === activeRow.current);
      const nearby = index < 0 ? [] : [rows[index], rows[index + 1], rows[index - 1]];
      const anchor = main && rows[index];
      write(key, {
        filters: filtersRef.current,
        scrollTop: main?.scrollTop ?? 0,
        rows: nearby.flatMap((row) => row?.dataset["crmListRow"] ?? []),
        ...(main &&
          anchor && {
            rowOffset: anchor.getBoundingClientRect().top - main.getBoundingClientRect().top,
          }),
      });
      activeRow.current = undefined;
    });
  }, [key, entry, list, router, scope]);

  function markRow(id: string) {
    activeRow.current = id;
  }

  const restore = useCallback(
    (ready: boolean) => {
      if (!pending || !ready) return;
      const frame = requestAnimationFrame(() => {
        const main = document.getElementById("workspace-content");
        if (!main) return;
        main.scrollTop = pending.scrollTop;
        let focused = false;
        for (const id of pending.rows) {
          const row = main.querySelector<HTMLElement>(`[data-crm-list-row="${CSS.escape(id)}"]`);
          const target = row?.querySelector<HTMLElement>("[data-crm-list-link]");
          if (row && target) {
            if (pending.rowOffset !== undefined) {
              main.scrollTop +=
                row.getBoundingClientRect().top -
                main.getBoundingClientRect().top -
                pending.rowOffset;
            }
            target.focus({ preventScroll: true });
            focused = true;
            break;
          }
        }
        if (!focused && pending.rows.length) main.focus({ preventScroll: true });
        setPending(undefined);
      });
      return () => cancelAnimationFrame(frame);
    },
    [pending],
  );

  return { filters, setFilters, origin, markRow, restore };
}

export function useLeadListBack(scope: string) {
  const router = useRouter();
  const { state } = useLocation();
  const origin = state.leadListOrigin;
  const list = origin?.scope === scope ? origin.list : undefined;
  return {
    list,
    back: (event: MouseEvent<HTMLAnchorElement>) => {
      if (
        !list ||
        !origin ||
        origin.index !== state.__TSR_index - 1 ||
        !router.history.canGoBack() ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.shiftKey
      )
        return;
      event.preventDefault();
      router.history.back();
    },
  };
}
