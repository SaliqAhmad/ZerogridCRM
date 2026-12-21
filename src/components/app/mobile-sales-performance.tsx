import { useId, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Home,
  Search,
  Star,
  X,
} from "lucide-react";
import { ProfileAvatar } from "./profile-avatar";
import type { InspectableTrainingMember } from "./training/training-inspect-dialog";
import { Button } from "@/components/ui/button";
import { OUTREACH_LABELS, OUTREACH_STATUSES } from "@/lib/household-sales";
import type { getSalesPerformance } from "@/lib/household-sales.functions";
import type { MemberTrainingSummary } from "@/lib/training-types";
import { cn } from "@/lib/utils";

type Row = Awaited<ReturnType<typeof getSalesPerformance>>["rows"][number];
type Props = {
  rows: Row[];
  total: number;
  page: number;
  term: string;
  search: string;
  updating: boolean;
  trainingUnavailable: boolean;
  onSearch: (value: string) => void;
  onPage: (page: number) => void;
  onInspect: (member: InspectableTrainingMember) => void;
  elapsed: (seconds: number | undefined) => string;
};

const results = [
  ["assigned", "Assigned", Home],
  ["followups", "Follow-ups", Clock],
  ["interested", "Interested", Star],
  ["converted", "Converted", CheckCircle2],
] as const;
const outcomeLabel = (value: number) => value.toLocaleString();
const pageSize = 25;
const outreachColumns =
  "grid grid-cols-[minmax(0,1.9fr)_repeat(4,minmax(0,1fr))_0.75rem] items-center gap-x-0.5 px-2.5";

export function MobileSalesPerformance({
  rows,
  total,
  page,
  term,
  search,
  updating,
  trainingUnavailable,
  onSearch,
  onPage,
  onInspect,
  elapsed,
}: Props) {
  const [panel, setPanel] = useState<"outreach" | "training">("outreach");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const searchId = useId();
  const pager = Math.max(1, Math.ceil(total / pageSize));
  const first = rows.length ? (page - 1) * pageSize + 1 : 0;
  const last = first ? first + rows.length - 1 : 0;
  const scope =
    pager > 1
      ? "Totals for this page"
      : search
        ? "Totals for matching salespeople"
        : "Current team totals";
  const teamCount = total === 1 ? "1 salesperson" : outcomeLabel(total) + " salespeople";
  const openSearch = searchOpen || term !== "";

  return (
    <div className="space-y-3 sm:hidden" data-mobile-performance>
      <section className="rounded-xl border bg-card p-3.5" aria-label="Outreach overview">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2">
          <h2 className="text-lg leading-tight font-semibold">Household outreach</h2>
          <span className="text-xs text-muted-foreground">{teamCount}</span>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">{scope}</p>
        <dl className="mt-3 grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border">
          {results.map(([key, label, Icon]) => (
            <div
              key={key}
              className={cn(
                "flex min-w-0 flex-col gap-1 bg-card px-2.5 py-2",
                key === "converted" && "bg-brand-soft",
              )}
            >
              <dt className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                {label}
              </dt>
              <dd className="text-xl leading-none font-semibold tabular-nums">
                {updating ? (
                  <span className="text-muted-foreground" aria-label="Updating">
                    —
                  </span>
                ) : (
                  outcomeLabel(rows.reduce((sum, row) => sum + Number(row[key]), 0))
                )}
              </dd>
            </div>
          ))}
        </dl>
        <details className="mt-2 text-xs text-muted-foreground">
          <summary className="cursor-pointer rounded-sm py-2 focus-visible:outline-2 focus-visible:outline-ring">
            How metrics are counted
          </summary>
          <p className="pb-1 leading-relaxed">
            Counts come from logged outreach. Conversion credit starts at rollout. The time to lead
            runs from assignment to conversion. Status averages include completed intervals only;
            reassignment or rolling back a status restarts timing.
          </p>
        </details>
      </section>

      <section className="min-w-0 rounded-xl border bg-card" aria-label="Salespeople">
        <div className="p-3.5 pb-2.5">
          <div className="flex min-h-11 items-center justify-between gap-2">
            <h2 className="text-base font-semibold">
              {panel === "outreach" ? "Salespeople" : "Training & certifications"}
            </h2>
            {(total >= 8 || openSearch) && (
              <Button
                variant="ghost"
                size="sm"
                type="button"
                aria-expanded={openSearch}
                aria-controls={openSearch ? searchId : undefined}
                aria-label={openSearch ? "Close salesperson search" : "Find a salesperson"}
                onClick={() => {
                  if (openSearch) onSearch("");
                  setSearchOpen(!openSearch);
                }}
                className="min-h-11 shrink-0"
              >
                {openSearch ? <X aria-hidden="true" /> : <Search aria-hidden="true" />}
                {openSearch ? "Close" : "Find"}
              </Button>
            )}
          </div>
          {openSearch && (
            <input
              id={searchId}
              type="search"
              className="field mt-1 mb-2 w-full"
              aria-label="Search salespeople"
              placeholder="Type a name…"
              maxLength={100}
              value={term}
              onChange={(event) => {
                setExpanded(null);
                onSearch(event.target.value);
              }}
            />
          )}
          <div
            className="grid grid-cols-2 gap-0.5 rounded-lg bg-muted p-0.5"
            role="group"
            aria-label="Salesperson report view"
          >
            {(
              [
                ["outreach", "Outreach"],
                ["training", "Training"],
              ] as const
            ).map(([key, title]) => (
              <button
                key={key}
                type="button"
                className="min-h-11 rounded-md px-2 text-sm font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                aria-pressed={panel === key}
                onClick={() => setPanel(key)}
              >
                {title}
              </button>
            ))}
          </div>
          <p role="status" className="mt-2.5 text-xs text-muted-foreground">
            {updating
              ? "Updating salespeople…"
              : search
                ? total === 1
                  ? "1 matching salesperson"
                  : outcomeLabel(total) + " matching salespeople"
                : pager > 1
                  ? outcomeLabel(first) + "–" + outcomeLabel(last) + " of " + teamCount
                  : panel === "training"
                    ? "Course completion and quiz results"
                    : "Tap a name to see outreach and timing."}
          </p>
        </div>

        {panel === "outreach" && rows.length > 0 && (
          <div className="border-t" data-outreach-roster>
            <div
              aria-hidden="true"
              className={cn(
                outreachColumns,
                "min-h-9 border-b bg-muted/40 py-1.5 text-[0.625rem] leading-tight font-medium text-muted-foreground",
              )}
            >
              <span className="pl-0.5">Salesperson</span>
              {results.map(([key, label]) => (
                <span
                  key={key}
                  data-outreach-column={key}
                  className="whitespace-nowrap text-center max-[369px]:text-[0.5625rem] max-[369px]:tracking-tight"
                >
                  {label}
                </span>
              ))}
            </div>
            <ul className="divide-y">
              {rows.map((row) => (
                <li key={row.user_id}>
                  <MobileOutreachRow
                    row={row}
                    open={expanded === row.user_id}
                    onToggle={() => setExpanded(expanded === row.user_id ? null : row.user_id)}
                    elapsed={elapsed}
                  />
                </li>
              ))}
            </ul>
          </div>
        )}

        {panel === "training" && (
          <>
            {trainingUnavailable ? (
              <p className="border-t p-3.5 text-sm text-muted-foreground">
                Training results are unavailable in this workspace.
              </p>
            ) : (
              rows.length > 0 && (
                <ul className="divide-y border-t">
                  {rows.map((row) => (
                    <li key={row.user_id}>
                      <MobileTrainingRow row={row} onInspect={onInspect} />
                    </li>
                  ))}
                </ul>
              )
            )}
            <div className="border-t px-3 py-1">
              <Button variant="ghost" size="sm" asChild>
                <Link to="/training" className="min-h-11">
                  Open Training <ArrowRight aria-hidden="true" />
                </Link>
              </Button>
            </div>
          </>
        )}

        {!rows.length && !updating && (
          <div className="space-y-1 border-t p-3.5 text-sm">
            <p>
              {search ? "No salespeople match your search." : "No salespeople have joined yet."}
            </p>
            {search && (
              <Button type="button" variant="ghost" size="sm" onClick={() => onSearch("")}>
                Clear search
              </Button>
            )}
          </div>
        )}
        {pager > 1 && (
          <nav
            className="flex items-center justify-between gap-2 border-t px-2.5 py-1.5"
            aria-label="Salesperson pages"
          >
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={updating || page <= 1}
              onClick={() => {
                setExpanded(null);
                onPage(page - 1);
              }}
            >
              Previous
            </Button>
            <span className="text-xs tabular-nums text-muted-foreground">
              Page {page} of {pager}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={updating || page >= pager}
              onClick={() => {
                setExpanded(null);
                onPage(page + 1);
              }}
            >
              Next
            </Button>
          </nav>
        )}
      </section>
    </div>
  );
}

function MobileOutreachRow({
  row,
  open,
  onToggle,
  elapsed,
}: {
  row: Row;
  open: boolean;
  onToggle: () => void;
  elapsed: Props["elapsed"];
}) {
  const detailsId = useId();
  const metricsId = useId();
  const measured = OUTREACH_STATUSES.filter((status) => row.timing?.[status] != null);
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? detailsId : undefined}
        aria-label={"Outreach for " + row.profile.name}
        aria-describedby={metricsId}
        onClick={onToggle}
        className={cn(
          outreachColumns,
          "min-h-12 w-full py-2 text-left hover:bg-muted/40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
          open && "bg-muted/50",
        )}
      >
        <span className="flex min-w-0 items-center gap-1.5 pr-1">
          <ProfileAvatar
            name={row.profile.name}
            path={row.profile.avatarPath}
            className="hidden size-6 shrink-0 min-[370px]:inline-flex"
          />
          <span className="min-w-0 text-xs leading-snug font-semibold [overflow-wrap:anywhere]">
            {row.profile.name}
          </span>
        </span>
        <span id={metricsId} className="contents">
          {results.map(([key, label]) => (
            <span key={key} data-outreach-value={key} className="min-w-0 text-center">
              <span className="sr-only">{label}: </span>
              <span
                className={cn(
                  "inline-block rounded-md px-0.5 py-0.5 text-xs leading-tight tabular-nums [overflow-wrap:anywhere]",
                  row[key] ? "font-semibold text-foreground" : "text-muted-foreground",
                  key === "converted" && row[key] > 0 && "bg-brand-soft px-1.5",
                )}
              >
                {outcomeLabel(row[key])}
              </span>{" "}
            </span>
          ))}
        </span>
        <ChevronDown
          aria-hidden="true"
          className={cn("size-3.5 shrink-0 text-muted-foreground", open && "rotate-180")}
        />
      </button>
      {open && (
        <div id={detailsId} className="space-y-3 border-t bg-muted/30 px-3.5 pt-3 pb-1">
          <h3 className="text-xs font-semibold">Recorded outreach</h3>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-2">
            {[
              ["Contacted", outcomeLabel(row.contacted)],
              ["Visited", outcomeLabel(row.visited)],
              ["Reached", outcomeLabel(row.hits)],
              [
                "Avg. time to lead",
                row.timing?.["conversion"] == null
                  ? "Not measured"
                  : elapsed(row.timing["conversion"]),
              ],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="text-sm font-medium tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          <div>
            <h3 className="border-b pb-1.5 text-xs font-semibold">Average time per status</h3>
            {measured.length ? (
              <dl className="divide-y text-sm">
                {measured.map((status) => (
                  <div key={status} className="flex items-baseline justify-between gap-3 py-1.5">
                    <dt className="text-muted-foreground">{OUTREACH_LABELS[status]}</dt>
                    <dd className="shrink-0 font-medium tabular-nums">
                      {elapsed(row.timing?.[status])}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="pt-2 text-xs text-muted-foreground">
                {row.timing
                  ? "No completed status intervals yet."
                  : "Status timing is unavailable."}
              </p>
            )}
          </div>
          <Button type="button" size="sm" variant="ghost" asChild>
            <Link
              to="/inbox"
              search={{ view: "assigned", owner: row.user_id }}
              className="min-h-11"
            >
              View assigned households <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
        </div>
      )}
    </>
  );
}

function summarizeTraining(t: MemberTrainingSummary) {
  if (t.totalCourses > 0 && t.certifiedCourses === t.totalCourses)
    return "Certified in all " + t.totalCourses + " courses";
  if (t.certifiedCourses > 0)
    return t.certifiedCourses + " of " + t.totalCourses + " courses certified";
  const modules = Object.values(t.courses);
  const completed = modules.reduce((sum, course) => sum + course.modulesCompleted, 0);
  const total = modules.reduce((sum, course) => sum + course.modulesTotal, 0);
  if (completed > 0) return completed + " of " + total + " modules complete";
  if (t.totalAttempts > 0) return "Quiz attempted · no certifications yet";
  return "Not started";
}

function MobileTrainingRow({ row, onInspect }: { row: Row; onInspect: Props["onInspect"] }) {
  const training = row.training;
  const progressId = useId();
  const content = (
    <>
      <ProfileAvatar
        name={row.profile.name}
        path={row.profile.avatarPath}
        className="size-8 shrink-0"
      />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold [overflow-wrap:anywhere]">
          {row.profile.name}
        </span>
        <span id={progressId} className="mt-0.5 block text-xs text-muted-foreground">
          {training ? summarizeTraining(training) : "No training data"}
        </span>
      </span>
      {training && (
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      )}
    </>
  );
  const styles = "flex min-h-14 w-full items-center gap-2.5 px-3.5 py-2 text-left";
  return training ? (
    <button
      type="button"
      aria-label={"Training for " + row.profile.name}
      aria-describedby={progressId}
      onClick={() =>
        onInspect({
          name: row.profile.name,
          subtitle: "Salesperson training progress",
          summary: training,
        })
      }
      className={cn(
        styles,
        "hover:bg-muted/40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
      )}
    >
      {content}
    </button>
  ) : (
    <div className={styles}>{content}</div>
  );
}
