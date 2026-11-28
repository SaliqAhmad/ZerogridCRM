import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { useEffect, useId, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { MapPin, X } from "lucide-react";
import { suggestParcelAddresses } from "@/lib/parcels.functions";
import type { AddressSuggestion } from "@/lib/parcels";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export function ParcelAddressSearch({
  orgId,
  town = "",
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
}: {
  orgId: string;
  town?: string;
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
}) {
  const fetchSuggestions = useServerFn(suggestParcelAddresses);
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const activeOption = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const hasClear = Boolean(value || onClear);
  const [debounced, setDebounced] = useState({ text: "", town: "" });
  useEffect(() => {
    const timer = setTimeout(() => setDebounced({ text: value.trim(), town: town.trim() }), 300);
    return () => clearTimeout(timer);
  }, [value, town]);
  const current = debounced.text === value.trim() && debounced.town === town.trim();
  const eligible = current && debounced.text.length >= 3;
  const suggestions = useQuery({
    queryKey: ["parcel-address-suggestions", orgId, debounced, includeTowns],
    queryFn: ({ signal }) =>
      fetchSuggestions({ data: { orgId, search: { ...debounced, includeTowns } }, signal }),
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
  const pick = (suggestion: AddressSuggestion) => {
    setOpen(false);
    setActive(-1);
    onPick(suggestion);
  };
  return (
    <div
      className="relative"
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
        autoComplete="off"
        className={cn("h-11", hasClear && "pr-11", inputClassName)}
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
          className="absolute inset-y-0 right-0 my-auto flex size-11 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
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
          className={
            inline
              ? "mt-2 overflow-hidden rounded-lg border border-border bg-card"
              : "absolute inset-x-0 top-full z-30 mt-1 overflow-hidden rounded-xl border border-border bg-card shadow-lg"
          }
        >
          {expanded && (
            <>
              {inline && (
                <p
                  className="border-b bg-muted/40 px-3 py-2 text-xs font-medium text-muted-foreground"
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
                    : "max-h-[min(16rem,40dvh)] overflow-y-auto overscroll-contain py-1"
                }
              >
                {items.map((item, i) => {
                  const divider = item.text.indexOf(",");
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
                        className={`flex min-h-11 w-full items-start gap-2 px-3 py-2.5 text-left text-sm ${active === i ? "bg-muted text-foreground" : "hover:bg-muted/60"}`}
                      >
                        <MapPin className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                        <span className="min-w-0 break-words">
                          {item.kind === "town" ? (
                            <>
                              <span className="block font-medium">{item.text}</span>
                              <span className="block text-xs text-muted-foreground">
                                Massachusetts town
                              </span>
                            </>
                          ) : divider < 0 ? (
                            item.text
                          ) : (
                            <>
                              <span className="block font-medium">
                                {item.text.slice(0, divider)}
                              </span>
                              <span className="block text-xs text-muted-foreground">
                                {item.text.slice(divider + 1).trim()}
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
              className="flex items-center gap-2 bg-muted/50 px-3 py-2.5 text-sm font-medium"
            >
              <LoadingSpinner className="size-3" />
              {includeTowns ? "Looking for matches…" : "Finding addresses and streets…"}
            </p>
          )}
          {eligible && suggestions.isError && (
            <p role="status" className="bg-muted/50 px-3 py-2.5 text-sm text-muted-foreground">
              {inline
                ? "Address suggestions are unavailable. You can enter the address manually."
                : "Suggestions unavailable. Enter the full address and choose Search."}
            </p>
          )}
          {eligible && suggestions.isSuccess && !suggestions.isFetching && items.length === 0 && (
            <p role="status" className="bg-muted/50 px-3 py-2.5 text-sm text-muted-foreground">
              {town
                ? "No suggestions in this town. Press Enter to search the map."
                : "No suggestions. Try adding a Massachusetts city or town."}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
