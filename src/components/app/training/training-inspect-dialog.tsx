import { useEffect, useState } from "react";
import { getTrainingCourse } from "@/lib/training-courses";
import type { MemberTrainingSummary, TrainingAttemptSummary } from "@/lib/training-types";
import { formatDate } from "@/lib/active-org";
import { countLabel } from "@/lib/count-label";
import { cn } from "@/lib/utils";
import { TRAINING_COURSES } from "@/lib/training-courses";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export type InspectableTrainingMember = {
  name: string;
  subtitle: string;
  summary: MemberTrainingSummary;
};

export function TrainingInspectDialog({
  member,
  onClose,
}: {
  member: InspectableTrainingMember | null;
  onClose: () => void;
}) {
  const [selectedAttempt, setSelectedAttempt] = useState<TrainingAttemptSummary | null>(null);

  useEffect(() => {
    setSelectedAttempt(member?.summary.recentAttempts[0] ?? null);
  }, [member]);

  return (
    <Dialog open={member !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
        {member && (
          <>
            <DialogHeader>
              <DialogTitle>{member.name}</DialogTitle>
              <DialogDescription>
                {member.subtitle} · {member.summary.totalAttempts}{" "}
                {countLabel(member.summary.totalAttempts, "attempt", "attempts")} ·{" "}
                {member.summary.certifiedCourses}/{member.summary.totalCourses} courses passed
              </DialogDescription>
            </DialogHeader>

            <div className="grid gap-2 sm:grid-cols-2">
              {TRAINING_COURSES.map((course) => {
                const st = member.summary.courses[course.id];
                if (!st) return null;
                return (
                  <div key={course.id} className="rounded-xl border bg-muted/30 p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-foreground">{course.shortTitle}</span>
                      {st.passed ? (
                        <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
                          Passed ({st.bestScorePercent}%)
                        </Badge>
                      ) : st.attemptsCount > 0 ? (
                        <Badge
                          variant="secondary"
                          className="bg-amber-500/15 text-amber-700 dark:text-amber-400"
                        >
                          Last: {st.latestScorePercent}%
                        </Badge>
                      ) : (
                        <Badge variant="secondary">
                          {st.modulesCompleted}/{st.modulesTotal} modules
                        </Badge>
                      )}
                    </div>
                    <p className="mt-1 text-muted-foreground">
                      {st.modulesCompleted}/{st.modulesTotal} modules complete · {st.attemptsCount}{" "}
                      {countLabel(st.attemptsCount, "attempt", "attempts")}
                      {st.reviewRequired ? " · Review required" : ""}
                    </p>
                  </div>
                );
              })}
            </div>

            {member.summary.recentAttempts.length === 0 ? (
              <p className="py-2 text-sm text-muted-foreground">No quiz attempts submitted yet.</p>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap gap-2">
                  {member.summary.recentAttempts.map((attempt) => {
                    const course = getTrainingCourse(attempt.courseId);
                    const active = selectedAttempt?.id === attempt.id;
                    return (
                      <Button
                        key={attempt.id}
                        size="sm"
                        variant={active ? "default" : "outline"}
                        onClick={() => setSelectedAttempt(attempt)}
                      >
                        {course?.shortTitle ?? attempt.courseId} #{attempt.attemptNumber} ·{" "}
                        {attempt.scorePercent}%
                      </Button>
                    );
                  })}
                </div>

                {selectedAttempt && (
                  <div className="space-y-4 rounded-xl border p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-foreground">
                          {getTrainingCourse(selectedAttempt.courseId)?.title}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Attempt #{selectedAttempt.attemptNumber} ·{" "}
                          {formatDate(selectedAttempt.submittedAt)} · {selectedAttempt.scoreCorrect}
                          /{selectedAttempt.scoreTotal} correct
                        </p>
                      </div>
                      <Badge
                        className={cn(
                          selectedAttempt.passed
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                            : "bg-destructive/15 text-destructive",
                        )}
                      >
                        {selectedAttempt.scorePercent}% ·{" "}
                        {selectedAttempt.passed ? "Passed" : "Not passed"}
                      </Badge>
                    </div>

                    <div className="grid gap-2 sm:grid-cols-2">
                      {selectedAttempt.moduleResults.map((mod) => (
                        <div
                          key={mod.moduleId}
                          className="flex items-center justify-between rounded-lg bg-muted/50 px-3 py-1.5 text-xs"
                        >
                          <span className="truncate pr-2">{mod.title}</span>
                          <span className="font-semibold tabular-nums">
                            {mod.correct}/{mod.total}
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="space-y-2">
                      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        Missed questions (
                        {selectedAttempt.questions.filter((q) => !q.isCorrect).length})
                      </p>
                      {selectedAttempt.questions.filter((q) => !q.isCorrect).length === 0 ? (
                        <p className="text-xs text-muted-foreground">None — 100% score.</p>
                      ) : (
                        selectedAttempt.questions
                          .filter((q) => !q.isCorrect)
                          .map((q) => (
                            <div
                              key={q.questionId}
                              className="rounded-lg border border-l-4 border-l-destructive p-3 text-xs"
                            >
                              <p className="font-medium text-foreground">
                                [{q.questionId}] {q.prompt}
                              </p>
                              <p className="mt-1 text-destructive">
                                Rep answered: {q.selectedAnswer}
                              </p>
                              <p className="mt-0.5 text-emerald-700 dark:text-emerald-400">
                                Correct: {q.correctAnswer}
                              </p>
                            </div>
                          ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
