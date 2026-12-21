import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { useEffect, useId, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Building2, MapPin, X } from "lucide-react";
import { suggestParcelAddresses } from "@/lib/parcels.functions";
import type { AddressSuggestion } from "@/lib/parcels";
import { mapLabel } from "@/lib/parcel-map-view";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export function ParcelAddressSearch({
  orgId,
  town = "",
  center,
  value,
  onChange,
  onClear,
  onPick,
  invalid = false,
  descriptionId,
  inline = false,
  includeTowns = false,
  inputClassName,
  placeholder,
  mobileMapSearch = false,
}: {
  orgId: string;
  town?: string;
  center?: [number, number] | undefined;
  value: string;
  onChange: (value: string) => void;
  onClear?: (() => void) | undefined;
  onPick: (suggestion: AddressSuggestion) => void;
  invalid?: boolean;
  descriptionId?: string | undefined;
  inline?: boolean;
  includeTowns?: boolean;
  inputClassName?: string | undefined;
  placeholder?: string;
  mobileMapSearch?: boolean;
}) {
  const fetchSuggestions = useServerFn(suggestParcelAddresses);
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const activeOption = useRef<HTMLButtonElement>(null);
  const suggestionPopup = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const hasClear = Boolean(value || onClear);
  const centerKey = center ? `${center[0].toFixed(3)},${center[1].toFixed(3)}` : "";
  const [debounced, setDebounced] = useState({ text: "", town: "" });
  useEffect(() => {
    const timer = setTimeout(() => setDebounced({ text: value.trim(), town: town.trim() }), 300);
    return () => clearTimeout(timer);
  }, [value, town]);
  const current = debounced.text === value.trim() && debounced.town === town.trim();
  const eligible = current && debounced.text.length >= 3;
  const suggestions = useQuery({
    queryKey: ["parcel-address-suggestions", orgId, debounced, includeTowns, centerKey],
    queryFn: ({ signal }) =>
      fetchSuggestions({
        data: { orgId, search: { ...debounced, includeTowns, ...(center ? { center } : {}) } },
        signal,
      }),
    enabled: open && eligible,
    staleTime: 5 * 60_000,
    gcTime: 5 * 60_000,
    retry: false,
  });
  const items = eligible ? (suggestions.data ?? []) : [];
  const expanded = open && eligible && items.length > 0;
  useEffect(() => {
    if (expanded && active >= 0) activeOption.current?.scrollIntoView({ block: "nearest" });
  }, [active, expanded]);
  useEffect(() => {
    if (!mobileMapSearch || !open) return;
    const viewport = window.visualViewport;
    const fitSuggestions = () => {
      const popup = suggestionPopup.current;
      if (!popup) return;
      const visibleBottom = viewport ? viewport.height + viewport.offsetTop : window.innerHeight;
      const available = visibleBottom - popup.getBoundingClientRect().top - 12;
      popup.style.setProperty("--map-suggestion-height", `${Math.max(0, Math.floor(available))}px`);
    };
    fitSuggestions();
    viewport?.addEventListener("resize", fitSuggestions);
    viewport?.addEventListener("scroll", fitSuggestions);
    window.addEventListener("resize", fitSuggestions);
    return () => {
      viewport?.removeEventListener("resize", fitSuggestions);
      viewport?.removeEventListener("scroll", fitSuggestions);
      window.removeEventListener("resize", fitSuggestions);
    };
  }, [mobileMapSearch, open, value]);
  const pick = (suggestion: AddressSuggestion) => {
    setOpen(false);
    setActive(-1);
    onPick(suggestion);
  };
  return (
    <div
      className={mobileMapSearch ? "relative max-sm:static" : "relative"}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) {
          setOpen(false);
          setActive(-1);
        }
      }}
    >
      <Input
        ref={input}
        id="parcel-search"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={expanded ? listId : undefined}
        aria-activedescendant={
          expanded && active >= 0 && items[active] ? `${listId}-${active}` : undefined
        }
        aria-invalid={invalid}
        aria-describedby={[`${listId}-hint`, descriptionId].filter(Boolean).join(" ")}
        enterKeyHint={mobileMapSearch ? "search" : undefined}
        autoComplete="off"
        className={cn(
          "h-11",
          hasClear && "pr-11",
          inputClassName,
          mobileMapSearch && "max-sm:pl-0 max-sm:text-base",
        )}
        value={value}
        required
        minLength={2}
        maxLength={160}
        placeholder={
          placeholder ??
          (includeTowns
            ? "Town, address, or street"
            : inline
              ? "Street address and town"
              : town
                ? `Search in ${town}`
                : "Address or street, town")
        }
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setOpen(true);
            if (items.length)
              setActive((i) =>
                e.key === "ArrowDown" ? (i + 1) % items.length : i <= 0 ? items.length - 1 : i - 1,
              );
          } else if (e.key === "Enter" && expanded && items[active]) {
            e.preventDefault();
            pick(items[active]!);
          } else if (e.key === "Escape" && open) {
            e.preventDefault();
            setOpen(false);
            setActive(-1);
          } else if (e.key === "Enter") {
            setOpen(false);
            setActive(-1);
          } else if (e.key === "Tab") {
            setOpen(false);
            setActive(-1);
          }
        }}
      />
      {hasClear && (
        <button
          type="button"
          aria-label={
            onClear ? "Clear search and return to property search" : "Clear address search"
          }
          className={cn(
            "absolute inset-y-0 right-0 my-auto flex size-11 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring",
            mobileMapSearch && "max-sm:right-11",
          )}
          onClick={() => {
            if (onClear) onClear();
            else onChange("");
            input.current?.focus();
            setOpen(false);
            setActive(-1);
          }}
        >
          <X className="size-3.5" />
        </button>
      )}
      <span id={`${listId}-hint`} className="sr-only">
        Type at least three characters. Use arrow keys to choose a suggestion and Enter to search.
        You can also enter a full address manually.
      </span>
      {open && value.trim().length >= 3 && (
        <div
          ref={suggestionPopup}
          className={
            inline
              ? "mt-2 overflow-hidden rounded-lg border border-border bg-card animate-in fade-in-0 slide-in-from-top-1 duration-150"
              : cn(
                  "absolute -left-1.5 top-full z-30 mt-2 w-[min(20.5rem,calc(100vw-1.5rem))] overflow-hidden rounded-xl border border-border/90 bg-popover p-1 shadow-lg animate-in fade-in-0 zoom-in-95 slide-in-from-top-1 duration-150",
                  mobileMapSearch &&
                    "max-sm:-left-[3px] max-sm:w-[calc(100%+6px)] max-sm:bg-card max-sm:max-h-[var(--map-suggestion-height,38dvh)] max-sm:overflow-y-auto max-sm:overscroll-contain max-sm:touch-pan-y max-sm:[&_button]:min-h-12 max-sm:[&_button]:text-sm max-sm:[&_button>span:first-child]:size-8 max-sm:[&_button>span:first-child]:bg-brand-soft max-sm:[&_button>span:first-child]:text-primary",
                )
          }
        >
          {expanded && (
            <>
              {inline && (
                <p
                  className="border-b bg-muted/40 px-3 py-1.5 text-xs font-medium text-muted-foreground"
                  role="status"
                >
                  {items.length} {items.length === 1 ? "matching address" : "matching addresses"}
                </p>
              )}
              <ul
                id={listId}
                role="listbox"
                aria-label={
                  includeTowns
                    ? "Town, address, and street suggestions"
                    : "Address and street suggestions"
                }
                className={
                  inline
                    ? "max-h-[min(16rem,36dvh)] divide-y overflow-y-auto overscroll-contain"
                    : cn(
                        "max-h-[min(15rem,38dvh)] space-y-0.5 overflow-y-auto overscroll-contain",
                        mobileMapSearch && "max-sm:max-h-none max-sm:overflow-visible",
                      )
                }
              >
                {items.map((item, i) => {
                  const divider = item.text.indexOf(",");
                  const primary = divider < 0 ? item.text : item.text.slice(0, divider);
                  const secondary = divider < 0 ? "" : item.text.slice(divider + 1).trim();
                  return (
                    <li key={item.magicKey} role="none">
                      <button
                        id={`${listId}-${i}`}
                        ref={active === i ? activeOption : undefined}
                        role="option"
                        aria-selected={active === i}
                        type="button"
                        tabIndex={-1}
                        onPointerDown={(e) => e.preventDefault()}
                        onClick={() => pick(item)}
                        className={`flex min-h-8 w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors ${active === i ? "bg-muted text-foreground" : "hover:bg-muted/70"}`}
                      >
                        <span className="grid size-6 shrink-0 place-items-center rounded-md bg-muted/70 text-muted-foreground">
                          {mobileMapSearch && item.kind === "town" && (
                            <Building2 className="size-3.5 sm:hidden" aria-hidden="true" />
                          )}
                          <MapPin
                            className={cn(
                              "size-3.5",
                              mobileMapSearch && item.kind === "town" && "max-sm:hidden",
                            )}
                            aria-hidden="true"
                          />
                        </span>
                        <span className="min-w-0 flex-1">
                          {item.kind === "town" ? (
                            <>
                              <span className="block truncate font-medium text-foreground">
                                {mapLabel(item.text)}
                              </span>
                              <span className="block truncate text-[11px] text-muted-foreground">
                                Massachusetts town
                              </span>
                            </>
                          ) : mobileMapSearch ? (
                            <>
                              <span className="block truncate font-medium text-foreground">
                                {mapLabel(primary)}
                              </span>
                              <span className="block truncate text-[11px] text-muted-foreground sm:hidden">
                                {/^[0-9]/.test(primary) ? "Address" : "Street"}
                                {secondary ? ` · ${mapLabel(secondary)}` : ""}
                              </span>
                              {secondary && (
                                <span className="hidden truncate text-[11px] text-muted-foreground sm:block">
                                  {mapLabel(secondary)}
                                </span>
                              )}
                            </>
                          ) : !secondary ? (
                            <span className="block truncate font-medium text-foreground">
                              {mapLabel(primary)}
                            </span>
                          ) : (
                            <>
                              <span className="block truncate font-medium text-foreground">
                                {mapLabel(primary)}
                              </span>
                              <span className="block truncate text-[11px] text-muted-foreground">
                                {mapLabel(secondary)}
                              </span>
                            </>
                          )}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          {(!current || suggestions.isFetching) && (
            <p
              role="status"
              className="flex items-center gap-2 rounded-lg bg-muted/40 px-2.5 py-2 text-xs font-medium text-foreground"
            >
              <LoadingSpinner className="size-3.5 text-primary" />
              {includeTowns ? "Looking for matches…" : "Finding addresses and streets…"}
            </p>
          )}
          {eligible && suggestions.isError && (
            <p
              role="status"
              className="rounded-lg bg-muted/40 px-2.5 py-2 text-xs text-muted-foreground"
            >
              {inline
                ? "Address suggestions are unavailable. You can enter the address manually."
                : "Suggestions unavailable. Enter the full address and choose Search."}
            </p>
          )}
          {eligible && suggestions.isSuccess && !suggestions.isFetching && items.length === 0 && (
            <p
              role="status"
              className="rounded-lg bg-muted/40 px-2.5 py-2 text-xs text-muted-foreground"
            >
              {includeTowns
                ? "No matching streets or addresses. Press Enter to search the map."
                : town
                  ? "No suggestions in this town. Press Enter to search the map."
                  : "No suggestions. Try adding a Massachusetts city or town."}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
