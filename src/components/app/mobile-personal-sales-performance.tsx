import { ArrowRight, ChevronDown, GraduationCap } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import type { MemberTrainingSummary } from "@/lib/training-types";

type PersonalPerformanceCounts = {
  assigned: number;
  followups: number;
  interested: number;
  converted: number;
  contacted: number;
  visited: number;
  hits: number;
};

const outcomes = [
  ["assigned", "Assigned households"],
  ["followups", "Open follow-ups"],
  ["interested", "Interested"],
  ["converted", "Converted to leads"],
] as const;
const contacts = [
  ["contacted", "By call or text"],
  ["visited", "In person"],
  ["hits", "Total reached"],
] as const;

export function MobilePersonalSalesPerformance({
  counts,
  training,
  trainingUnavailable,
  onTrainingDetails,
}: {
  counts: PersonalPerformanceCounts | undefined;
  training: MemberTrainingSummary | null | undefined;
  trainingUnavailable: boolean | undefined;
  onTrainingDetails: (() => void) | undefined;
}) {
  const number = (value: number) => Number(value).toLocaleString();
  const certified = training?.certifiedCourses ?? 0;
  const courses = training?.totalCourses ?? 0;
  const complete = courses > 0 && certified === courses;
  return (
    <div className="space-y-3 sm:hidden">
      <section
        aria-label="My household outreach"
        className="overflow-hidden rounded-xl border bg-card"
      >
        <div className="flex items-start justify-between gap-2 px-3.5 py-3">
          <div className="min-w-0 space-y-0.5">
            <h2 className="text-base font-semibold tracking-tight">My household outreach</h2>
            <p className="text-xs text-muted-foreground">Assignments and progress</p>
          </div>
          <Link
            to="/inbox"
            search={{ view: "assigned", owner: "mine" }}
            className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-md text-xs font-medium text-primary focus-visible:outline-2 focus-visible:outline-ring"
          >
            My households <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        </div>
        {counts ? (
          <>
            <dl className="grid grid-cols-2 gap-px border-y bg-border">
              {outcomes.map(([key, label]) => (
                <div key={key} className="min-w-0 bg-card px-3.5 py-2.5">
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd
                    className={
                      key === "followups" && counts[key] > 0
                        ? "mt-0.5 text-xl font-semibold tabular-nums text-primary [overflow-wrap:anywhere]"
                        : "mt-0.5 text-xl font-semibold tabular-nums [overflow-wrap:anywhere]"
                    }
                  >
                    {number(counts[key])}
                  </dd>
                </div>
              ))}
            </dl>
            <details className="group">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-md px-3.5 text-xs font-medium focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
                Contact activity
                <ChevronDown
                  className="size-4 shrink-0 text-muted-foreground group-open:rotate-180"
                  aria-hidden="true"
                />
              </summary>
              <div className="space-y-2 border-t px-3.5 py-2.5">
                <dl className="grid grid-cols-3 gap-x-2">
                  {contacts.map(([key, label]) => (
                    <div className="min-w-0" key={key}>
                      <dt className="text-[11px] leading-tight text-muted-foreground">{label}</dt>
                      <dd className="text-sm font-semibold tabular-nums [overflow-wrap:anywhere]">
                        {number(counts[key])}
                      </dd>
                    </div>
                  ))}
                </dl>
                <p className="text-[11px] leading-snug text-muted-foreground">
                  Counts successful contacts only. A household can appear in both groups but counts
                  once in Total reached.
                </p>
              </div>
            </details>
          </>
        ) : (
          <p className="border-t px-3.5 py-3 text-sm text-muted-foreground">
            Your outreach totals aren’t available yet. You can still open your assigned households.
          </p>
        )}
      </section>
      <section
        aria-label="My training and certifications"
        className="space-y-3 rounded-xl border bg-card p-3.5"
      >
        <div className="flex items-start gap-2.5">
          <GraduationCap className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
          <div className="min-w-0 flex-1 space-y-0.5">
            <h2 className="text-sm font-semibold">Training & certifications</h2>
            <p className="text-xs text-muted-foreground">
              {trainingUnavailable
                ? "Training progress is unavailable here."
                : courses > 0
                  ? certified + " of " + courses + " courses certified"
                  : "Find courses and track your progress in Training."}
            </p>
          </div>
        </div>
        {!trainingUnavailable && courses > 0 && (
          <progress
            aria-label="Courses certified"
            value={Math.min(certified, courses)}
            max={courses}
            className="block h-1.5 w-full overflow-hidden rounded-full accent-primary [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-primary [&::-moz-progress-bar]:rounded-full [&::-moz-progress-bar]:bg-primary"
          />
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" size="sm" className="min-h-11">
            <Link to="/training">{complete || !training ? "Open Training" : "Go to Training"}</Link>
          </Button>
          {!trainingUnavailable && training && onTrainingDetails && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-h-11"
              onClick={onTrainingDetails}
            >
              View course details
            </Button>
          )}
        </div>
      </section>
    </div>
  );
}
