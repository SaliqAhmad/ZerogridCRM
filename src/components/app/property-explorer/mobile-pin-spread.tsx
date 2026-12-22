import { useId, useLayoutEffect, useRef, useState } from "react";
import type mapboxgl from "mapbox-gl";
import { ChevronLeft, ChevronRight, MapPin } from "lucide-react";

export type HouseholdChoice = {
  footprint: string;
  position: [number, number];
  address: string;
  town: string;
};

export type PinSpread = {
  choices: HouseholdChoice[];
  position: [number, number];
  trigger?: HTMLButtonElement | undefined;
};

const pageSize = 6;

function displayAddress(raw: string) {
  const [, street = raw, unit = ""] =
    raw.match(/^(.+?)\s*,?\s+(?:((?:unit|apt\.?|suite)\s+\S.*|#\s*\S.*))$/i) ?? [];
  const name = street.trim();
  // Assessor records often use all caps; preserve mixed case and short directionals.
  const title =
    name === name.toUpperCase()
      ? name.replace(/(?:^|[\s-])[A-Z][A-Z]+/g, (word) => {
          if (/^\s*(?:NE|NW|SE|SW|US|RR|PO)$/i.test(word)) return word;
          return word.toLowerCase().replace(/[a-z]/, (letter) => letter.toUpperCase());
        })
      : name;
  const detail = unit
    .trim()
    .replace(
      /^(UNIT|APT\.?|SUITE)\b/i,
      (word) => word[0]!.toUpperCase() + word.slice(1).toLowerCase(),
    );
  return { title, detail };
}
const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(min, max), Math.max(min, value));

export function MobilePinSpread({
  map,
  spread,
  onSelect,
}: {
  map: mapboxgl.Map;
  spread: PinSpread;
  onSelect: (choice: HouseholdChoice) => void;
}) {
  const [page, setPage] = useState(0);
  const first = useRef<HTMLButtonElement>(null);
  const clearBadge = useId();
  const { choices, position } = spread;
  const source = map.project(position);
  const box = map.getCanvas();
  const pages = Math.ceil(choices.length / pageSize);
  const visible = choices
    .slice(page * pageSize, (page + 1) * pageSize)
    .map((choice) => ({ choice, anchor: map.project(choice.position) }))
    .sort((a, b) => a.anchor.x - b.anchor.x || a.anchor.y - b.anchor.y);
  const columns = 2;
  const rows = Math.ceil(visible.length / columns);
  const gapX = Math.min(146, (box.clientWidth - 16) / columns);
  const gapY = 58;
  const width = gapX * columns;
  const height = gapY * rows;
  const left = clamp(source.x - width / 2, 8, box.clientWidth - width - 8);
  // Put the pins just above the original point when there is room, otherwise below it.
  const top = clamp(
    source.y - height - 26 >= 64 ? source.y - height - 26 : source.y + 24,
    60,
    box.clientHeight - height - (pages > 1 ? 80 : 50),
  );
  const pins = visible.map(({ choice, anchor }, index) => {
    const row = Math.floor(index / columns);
    const column = index % columns;
    const rowSize = Math.min(columns, visible.length - row * columns);
    return {
      choice,
      anchor,
      ...displayAddress(choice.address),
      x: left + width / 2 + (column - (rowSize - 1) / 2) * gapX,
      y: top + gapY * (row + 0.5),
    };
  });
  useLayoutEffect(() => {
    first.current?.focus({ preventScroll: true });
  }, [page]);

  return (
    <div
      role="group"
      aria-label="Nearby household pins"
      className="pointer-events-none absolute inset-0 z-10 sm:hidden"
    >
      <span className="sr-only" role="status">
        Select a household pin. Press Escape to close.
      </span>
      <svg aria-hidden="true" className="absolute inset-0 size-full overflow-hidden" fill="none">
        {spread.trigger && (
          <defs>
            <mask id={clearBadge} maskUnits="userSpaceOnUse" x="0" y="0" width="100%" height="100%">
              <rect width="100%" height="100%" fill="white" />
              <circle cx={source.x} cy={source.y} r="16" fill="black" />
            </mask>
          </defs>
        )}
        <g mask={spread.trigger ? "url(#" + clearBadge + ")" : undefined}>
          {pins.map(({ choice, anchor, x, y }) => {
            // Meet the nearest horizontal edge instead of drawing a diagonal under the label.
            const edgeX = x + clamp((anchor.x - x) * 0.35, -24, 24);
            const edgeY = y + (anchor.y >= y ? 24 : -24);
            const bend = (edgeY - anchor.y) * 0.52;
            const path =
              "M" +
              anchor.x +
              "," +
              anchor.y +
              " C" +
              anchor.x +
              "," +
              (anchor.y + bend) +
              " " +
              edgeX +
              "," +
              (edgeY - bend) +
              " " +
              edgeX +
              "," +
              edgeY;
            return (
              <g key={choice.footprint} strokeLinecap="round">
                <path d={path} stroke="#102c20" strokeOpacity=".38" strokeWidth="2.8" />
                <path
                  data-pin-leader=""
                  d={path}
                  stroke="#edf5ee"
                  strokeOpacity=".9"
                  strokeWidth="1.25"
                />
                <circle
                  cx={anchor.x}
                  cy={anchor.y}
                  r="2.25"
                  fill="#245b42"
                  stroke="#edf5ee"
                  strokeWidth="1"
                />
              </g>
            );
          })}
        </g>
      </svg>
      {pins.map(({ choice, title, detail, x, y }, index) => (
        <button
          key={choice.footprint}
          ref={index === 0 ? first : undefined}
          type="button"
          aria-label={
            "Open " +
            title +
            (detail ? ", " + detail : "") +
            (choice.town ? ", " + choice.town : "")
          }
          onClick={(event) => {
            event.stopPropagation();
            onSelect(choice);
          }}
          style={{ left: x, top: y, width: gapX - 8 }}
          className="pointer-events-auto absolute flex h-12 -translate-x-1/2 -translate-y-1/2 cursor-pointer items-center gap-1.5 rounded-xl border border-[#b0c6b7] bg-[#fcfefb] px-2 text-left text-[#102c20] shadow-[0_2px_8px_#102c204d] active:bg-[#e4f1e7] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c6f279]"
        >
          <span
            aria-hidden="true"
            className="grid size-5.5 shrink-0 place-items-center rounded-full bg-[#e1efe4] text-[#245b42]"
          >
            <MapPin className="size-3.5" strokeWidth={2} />
          </span>
          <span className="min-w-0">
            <span className="line-clamp-2 text-xs leading-tight font-semibold [overflow-wrap:anywhere]">
              {title}
            </span>
            {detail && (
              <span className="block truncate text-[10px] leading-tight font-medium text-[#426253]">
                {detail}
              </span>
            )}
          </span>
        </button>
      ))}
      {pages > 1 && (
        <div
          className="pointer-events-auto absolute flex -translate-x-1/2 items-center rounded-full border bg-card px-0.5 text-[11px] font-semibold text-card-foreground shadow-sm"
          style={{ left: left + width / 2, top: top + height + 3 }}
        >
          <button
            type="button"
            aria-label="Previous household pins"
            className="grid size-11 place-items-center rounded-full focus-visible:outline-2 disabled:opacity-40"
            disabled={!page}
            onClick={() => setPage(page - 1)}
          >
            <ChevronLeft className="size-4" aria-hidden="true" />
          </button>
          <span aria-live="polite">
            {page * pageSize + 1}–{Math.min((page + 1) * pageSize, choices.length)} of{" "}
            {choices.length}
          </span>
          <button
            type="button"
            aria-label="More household pins"
            className="grid size-11 place-items-center rounded-full focus-visible:outline-2 disabled:opacity-40"
            disabled={page + 1 >= pages}
            onClick={() => setPage(page + 1)}
          >
            <ChevronRight className="size-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
