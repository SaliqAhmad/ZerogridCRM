import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Printer,
  RotateCcw,
  XCircle,
} from "lucide-react";
import type { TrainingCourse } from "@/lib/training-courses";
import {
  markTrainingModuleComplete,
  startTrainingQuiz,
  submitTrainingQuiz,
  type ActiveQuizSession,
  type CourseProgressState,
  type TrainingAttemptSummary,
} from "@/lib/training.functions";
import { formatDate } from "@/lib/active-org";
import { userErrorMessage } from "@/lib/user-error";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { TrainingModuleRenderer } from "./training-module-renderer";

type PlayerView = "overview" | "module" | "quiz" | "result";

export function TrainingCoursePlayer({
  orgId,
  repName,
  repEmail,
  course,
  progress,
  unavailable,
  onBackToCatalog,
}: {
  orgId: string;
  repName: string;
  repEmail: string;
  course: TrainingCourse;
  progress: CourseProgressState;
  unavailable: boolean;
  onBackToCatalog: () => void;
}) {
  const queryClient = useQueryClient();
  const markCompleteFn = useServerFn(markTrainingModuleComplete);
  const startQuizFn = useServerFn(startTrainingQuiz);
  const submitQuizFn = useServerFn(submitTrainingQuiz);

  const [view, setView] = useState<PlayerView>(progress.activeQuiz ? "quiz" : "overview");
  const [moduleIndex, setModuleIndex] = useState(0);
  const [activeQuiz, setActiveQuiz] = useState<ActiveQuizSession | null>(progress.activeQuiz);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [lastSubmitted, setLastSubmitted] = useState<TrainingAttemptSummary | null>(null);

  const viewedCount = course.modules.filter((m) => progress.viewedModules[m.id] === true).length;
  const allModulesComplete = viewedCount === course.modules.length;
  const inQuiz = view === "quiz" && activeQuiz !== null;

  const invalidateTraining = async () => {
    await queryClient.invalidateQueries({ queryKey: ["training-overview", orgId] });
    await queryClient.invalidateQueries({ queryKey: ["training-team", orgId] });
    await queryClient.invalidateQueries({ queryKey: ["sales-performance", orgId] });
  };

  const moduleMutation = useMutation({
    mutationFn: (vars: { moduleId: string; completed: boolean; nextIndex: number | "done" }) =>
      markCompleteFn({
        data: { orgId, courseId: course.id, moduleId: vars.moduleId, completed: vars.completed },
      }),
    onSuccess: async (_res, vars) => {
      await invalidateTraining();
      if (vars.nextIndex === "done") {
        setView("overview");
      } else {
        setModuleIndex(vars.nextIndex);
      }
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    onError: (err) => {
      toast.error(userErrorMessage(err, "Could not save module completion."));
    },
  });

  const startQuizMutation = useMutation({
    mutationFn: () => startQuizFn({ data: { orgId, courseId: course.id } }),
    onSuccess: async (session) => {
      setActiveQuiz(session);
      setQuestionIndex(0);
      setAnswers({});
      setView("quiz");
      await invalidateTraining();
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    onError: (err) => {
      toast.error(userErrorMessage(err, "Could not start the quiz."));
    },
  });

  const submitQuizMutation = useMutation({
    mutationFn: (quizId: string) => submitQuizFn({ data: { orgId, attemptId: quizId, answers } }),
    onSuccess: async (res) => {
      setActiveQuiz(null);
      setLastSubmitted(res.attempt);
      setView("result");
      await invalidateTraining();
      if (res.attempt.passed) {
        toast.success(`Passed with ${res.attempt.scorePercent}%!`);
      } else {
        toast.info(
          `Scored ${res.attempt.scorePercent}%. Review the highlighted modules and retry.`,
        );
      }
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    onError: (err) => {
      toast.error(userErrorMessage(err, "Could not submit your quiz."));
    },
  });

  const openModule = (idx: number) => {
    setModuleIndex(idx);
    setView("module");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const firstUnfinishedIndex = Math.max(
    0,
    course.modules.findIndex((m) => progress.viewedModules[m.id] !== true),
  );

  const activeModule = course.modules[moduleIndex] ?? course.modules[0]!;
  const currentQuestion = activeQuiz?.questions[questionIndex];
  const answeredCount = activeQuiz
    ? activeQuiz.questions.filter((q) => typeof answers[q.questionId] === "number").length
    : 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 print:hidden">
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="ghost" size="sm" onClick={onBackToCatalog} disabled={inQuiz}>
            <ArrowLeft className="size-4" /> All courses
          </Button>
          <div className="h-4 w-px bg-border" />
          <div>
            <p className="text-sm font-semibold text-foreground">{course.shortTitle}</p>
            <p className="text-xs text-muted-foreground">
              {repName} ({repEmail}) · v{course.version}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {progress.passesCount > 0 ? (
            <Badge className="bg-emerald-500/15 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-400">
              <CheckCircle2 className="mr-1 size-3.5" /> Certified ({progress.bestScorePercent}%)
            </Badge>
          ) : (
            <Badge variant="secondary">
              {viewedCount}/{course.modules.length} modules complete
            </Badge>
          )}
          {progress.attemptsCount > 0 && (
            <Badge variant="outline">
              {progress.attemptsCount} {progress.attemptsCount === 1 ? "attempt" : "attempts"}
            </Badge>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[270px_1fr]">
        {/* Sidebar Navigation */}
        <aside className="rounded-xl border bg-card p-3 lg:sticky lg:top-4 print:hidden">
          <button
            type="button"
            disabled={inQuiz}
            onClick={() => setView("overview")}
            className={cn(
              "mb-2 flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-sm font-medium transition-colors hover:bg-muted disabled:opacity-50",
              view === "overview" && "bg-primary/10 text-primary",
            )}
          >
            <span>Course Overview</span>
            <span className="text-xs text-muted-foreground">
              {Math.round((viewedCount / course.modules.length) * 100)}%
            </span>
          </button>

          <p className="px-2.5 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Modules
          </p>
          <div className="space-y-1">
            {course.modules.map((mod, idx) => {
              const done = progress.viewedModules[mod.id] === true;
              const needsReview = !done && progress.reviewModules.includes(mod.id);
              const isActive = view === "module" && moduleIndex === idx;
              return (
                <button
                  key={mod.id}
                  type="button"
                  disabled={inQuiz}
                  onClick={() => openModule(idx)}
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50",
                    isActive && "bg-primary/10 font-medium text-primary",
                  )}
                >
                  <span
                    className={cn(
                      "grid size-5 shrink-0 place-items-center rounded-full border text-[11px] font-semibold",
                      done
                        ? "border-primary bg-primary text-primary-foreground"
                        : needsReview
                          ? "border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-400"
                          : "border-border text-muted-foreground",
                    )}
                  >
                    {done ? <Check className="size-3" /> : idx + 1}
                  </span>
                  <span className="line-clamp-2">{mod.title}</span>
                </button>
              );
            })}
          </div>

          <p className="px-2.5 pt-4 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Final Quiz
          </p>
          <button
            type="button"
            disabled={
              unavailable ||
              (!allModulesComplete && !activeQuiz) ||
              inQuiz ||
              startQuizMutation.isPending
            }
            onClick={() => {
              if (activeQuiz) {
                setView("quiz");
              } else {
                startQuizMutation.mutate();
              }
            }}
            className={cn(
              "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50",
              inQuiz && "bg-primary/10 font-medium text-primary",
            )}
          >
            <span
              className={cn(
                "grid size-5 shrink-0 place-items-center rounded-full border text-[11px] font-semibold",
                progress.passesCount > 0
                  ? "border-emerald-600 bg-emerald-600 text-white"
                  : "border-border text-muted-foreground",
              )}
            >
              {progress.passesCount > 0 ? <Check className="size-3" /> : "Q"}
            </span>
            <span>
              {activeQuiz ? "Resume Quiz" : `Quiz (${course.questionsPerAttempt} questions)`}
            </span>
          </button>
        </aside>

        {/* Main Content Panel */}
        <section className="min-w-0">
          {view === "overview" && (
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline">Course v{course.version}</Badge>
                  <Badge variant="secondary">Pass mark {course.passPercent}%</Badge>
                  <Badge variant="secondary">
                    {course.questionsPerAttempt} questions (pool of {course.poolSize})
                  </Badge>
                </div>
                <CardTitle className="mt-2 text-2xl">{course.title}</CardTitle>
                <CardDescription>{course.description}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                {progress.latestAttempt &&
                  !progress.latestAttempt.passed &&
                  progress.reviewModules.length > 0 && (
                    <div className="rounded-xl border-l-4 border-amber-500 bg-amber-500/10 p-4 text-sm">
                      <p className="font-semibold text-foreground">
                        Last attempt: {progress.latestAttempt.scorePercent}% (needs{" "}
                        {course.passPercent}% to pass)
                      </p>
                      <p className="mt-1 text-muted-foreground">
                        Review all modules before retaking the quiz. Modules highlighted in amber
                        cover topics you missed.
                      </p>
                    </div>
                  )}

                {progress.passesCount > 0 && (
                  <div className="rounded-xl border-l-4 border-emerald-500 bg-emerald-500/10 p-4 text-sm">
                    <p className="font-semibold text-foreground">
                      You have passed this course (best score: {progress.bestScorePercent}%).
                    </p>
                    <p className="mt-1 text-muted-foreground">
                      You can review any module or retake the quiz whenever you like.
                    </p>
                  </div>
                )}

                <div>
                  <div className="mb-1.5 flex items-center justify-between text-sm">
                    <span className="font-medium text-foreground">Module progress</span>
                    <span className="text-muted-foreground">
                      {viewedCount} of {course.modules.length} complete
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-primary transition-all duration-300"
                      style={{
                        width: `${Math.round((viewedCount / course.modules.length) * 100)}%`,
                      }}
                    />
                  </div>
                </div>

                <div className="divide-y rounded-xl border">
                  {course.modules.map((mod, idx) => {
                    const done = progress.viewedModules[mod.id] === true;
                    const needsReview = !done && progress.reviewModules.includes(mod.id);
                    return (
                      <div
                        key={mod.id}
                        className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                      >
                        <div className="flex items-center gap-3">
                          <span
                            className={cn(
                              "grid size-6 shrink-0 place-items-center rounded-full border text-xs font-semibold",
                              done
                                ? "border-primary bg-primary text-primary-foreground"
                                : needsReview
                                  ? "border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-400"
                                  : "border-border text-muted-foreground",
                            )}
                          >
                            {done ? <Check className="size-3.5" /> : idx + 1}
                          </span>
                          <div>
                            <p className="text-sm font-medium text-foreground">{mod.title}</p>
                            <p className="text-xs text-muted-foreground">
                              {mod.draw} {mod.draw === 1 ? "question" : "questions"} on quiz
                              {needsReview ? " · Review recommended" : ""}
                            </p>
                          </div>
                        </div>
                        <Button variant="ghost" size="sm" onClick={() => openModule(idx)}>
                          {done ? "Review" : "Open"} <ArrowRight className="size-3.5" />
                        </Button>
                      </div>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  {unavailable ? (
                    <Button onClick={() => openModule(0)}>
                      Read Module 1 <ArrowRight className="size-4" />
                    </Button>
                  ) : activeQuiz ? (
                    <Button onClick={() => setView("quiz")}>
                      Resume Quiz ({answeredCount}/{activeQuiz.questions.length})
                    </Button>
                  ) : allModulesComplete ? (
                    <Button
                      onClick={() => startQuizMutation.mutate()}
                      disabled={startQuizMutation.isPending}
                    >
                      <ClipboardCheck className="size-4" />
                      {startQuizMutation.isPending ? "Preparing Quiz…" : "Take the Quiz"}
                    </Button>
                  ) : (
                    <Button onClick={() => openModule(firstUnfinishedIndex)}>
                      {viewedCount > 0
                        ? `Continue Module ${firstUnfinishedIndex + 1}`
                        : "Start Module 1"}
                      <ArrowRight className="size-4" />
                    </Button>
                  )}

                  {progress.latestAttempt && (
                    <Button
                      variant="outline"
                      onClick={() => {
                        setLastSubmitted(progress.latestAttempt);
                        setView("result");
                      }}
                    >
                      View Last Result ({progress.latestAttempt.scorePercent}%)
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          )}

          {view === "module" && (
            <Card>
              <CardHeader className="border-b pb-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-primary">
                    Module {moduleIndex + 1} of {course.modules.length}
                  </span>
                  {progress.viewedModules[activeModule.id] && (
                    <Badge variant="secondary">
                      <Check className="mr-1 size-3" /> Completed
                    </Badge>
                  )}
                </div>
                <CardTitle className="text-2xl">{activeModule.title}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-6 pt-6">
                {progress.reviewModules.includes(activeModule.id) &&
                  !progress.viewedModules[activeModule.id] && (
                    <div className="flex items-start gap-2.5 rounded-xl border-l-4 border-amber-500 bg-amber-500/10 p-3.5 text-sm">
                      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                      <div>
                        <p className="font-semibold text-foreground">Review this module closely</p>
                        <p className="text-muted-foreground">
                          You missed questions from this topic on your last attempt.
                        </p>
                      </div>
                    </div>
                  )}

                <TrainingModuleRenderer blocks={activeModule.blocks} />

                <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-5">
                  <Button
                    variant="outline"
                    disabled={moduleIndex === 0 || moduleMutation.isPending}
                    onClick={() => openModule(moduleIndex - 1)}
                  >
                    <ArrowLeft className="size-4" /> Back
                  </Button>

                  {unavailable ? (
                    <Button
                      onClick={() =>
                        moduleIndex < course.modules.length - 1
                          ? openModule(moduleIndex + 1)
                          : setView("overview")
                      }
                    >
                      {moduleIndex < course.modules.length - 1 ? "Next module" : "Back to overview"}
                      <ArrowRight className="size-4" />
                    </Button>
                  ) : (
                    <Button
                      disabled={moduleMutation.isPending}
                      onClick={() =>
                        moduleMutation.mutate({
                          moduleId: activeModule.id,
                          completed: true,
                          nextIndex:
                            moduleIndex < course.modules.length - 1 ? moduleIndex + 1 : "done",
                        })
                      }
                    >
                      {moduleMutation.isPending
                        ? "Saving…"
                        : moduleIndex < course.modules.length - 1
                          ? "Mark complete & continue"
                          : "Complete module & finish"}
                      <ArrowRight className="size-4" />
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          )}

          {view === "quiz" && activeQuiz && currentQuestion && (
            <Card>
              <CardHeader className="border-b pb-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-primary">
                    Question {questionIndex + 1} of {activeQuiz.questions.length}
                  </span>
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Clock className="size-3.5" /> {answeredCount}/{activeQuiz.questions.length}{" "}
                    answered
                  </span>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-primary transition-all duration-200"
                    style={{
                      width: `${Math.round(((questionIndex + 1) / activeQuiz.questions.length) * 100)}%`,
                    }}
                  />
                </div>
              </CardHeader>
              <CardContent className="space-y-5 pt-6">
                <div>
                  <p className="text-xs font-medium text-muted-foreground">
                    Topic: {currentQuestion.moduleTitle}
                  </p>
                  <h2 className="mt-1.5 text-lg font-semibold leading-snug text-foreground">
                    {currentQuestion.prompt}
                  </h2>
                </div>

                <div className="space-y-2.5" role="radiogroup" aria-label={currentQuestion.prompt}>
                  {currentQuestion.choices.map((choice) => {
                    const selected = answers[currentQuestion.questionId] === choice.index;
                    return (
                      <label
                        key={choice.index}
                        className={cn(
                          "flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 text-sm transition-colors hover:bg-muted/50",
                          selected && "border-primary bg-primary/10",
                        )}
                      >
                        <input
                          type="radio"
                          name={`q-${currentQuestion.questionId}`}
                          value={choice.index}
                          checked={selected}
                          onChange={() =>
                            setAnswers((prev) => ({
                              ...prev,
                              [currentQuestion.questionId]: choice.index,
                            }))
                          }
                          className="mt-0.5 size-4 accent-primary"
                        />
                        <span className="text-foreground">{choice.label}</span>
                      </label>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-5">
                  <Button
                    variant="outline"
                    disabled={questionIndex === 0 || submitQuizMutation.isPending}
                    onClick={() => setQuestionIndex((i) => Math.max(0, i - 1))}
                  >
                    <ArrowLeft className="size-4" /> Previous
                  </Button>

                  {questionIndex < activeQuiz.questions.length - 1 ? (
                    <Button
                      disabled={typeof answers[currentQuestion.questionId] !== "number"}
                      onClick={() => {
                        setQuestionIndex((i) => i + 1);
                        window.scrollTo({ top: 0, behavior: "smooth" });
                      }}
                    >
                      Next <ArrowRight className="size-4" />
                    </Button>
                  ) : (
                    <Button
                      disabled={
                        answeredCount < activeQuiz.questions.length || submitQuizMutation.isPending
                      }
                      onClick={() => submitQuizMutation.mutate(activeQuiz.attemptId)}
                    >
                      {submitQuizMutation.isPending ? "Grading Quiz…" : "Submit Quiz"}
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          )}

          {view === "result" && lastSubmitted && (
            <TrainingAttemptResultCard
              course={course}
              attempt={lastSubmitted}
              onReviewCourse={() => openModule(0)}
              onBackToOverview={() => setView("overview")}
            />
          )}

          <p className="mt-4 text-center text-xs text-muted-foreground print:hidden">
            {course.footerNote}
          </p>
        </section>
      </div>
    </div>
  );
}

export function TrainingAttemptResultCard({
  course,
  attempt,
  onReviewCourse,
  onBackToOverview,
}: {
  course: TrainingCourse;
  attempt: TrainingAttemptSummary;
  onReviewCourse: () => void;
  onBackToOverview: () => void;
}) {
  return (
    <Card>
      <CardHeader className="border-b pb-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Attempt #{attempt.attemptNumber} · {formatDate(attempt.submittedAt)}
            </p>
            <div className="mt-1 flex items-baseline gap-3">
              <span
                className={cn(
                  "text-4xl font-bold tracking-tight tabular-nums",
                  attempt.passed ? "text-emerald-600 dark:text-emerald-400" : "text-destructive",
                )}
              >
                {attempt.scorePercent}%
              </span>
              <Badge
                className={cn(
                  attempt.passed
                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                    : "bg-destructive/15 text-destructive",
                )}
              >
                {attempt.passed ? "Passed" : "Not passed"}
              </Badge>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              {attempt.scoreCorrect} of {attempt.scoreTotal} correct (pass mark{" "}
              {attempt.passPercent}%). Total passes to date: {attempt.passCountToDate}.
            </p>
          </div>
          {attempt.passed && (
            <Button variant="outline" onClick={() => window.print()} className="print:hidden">
              <Printer className="size-4" /> Print Certificate
            </Button>
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-6 pt-6">
        {attempt.passed ? (
          <div className="rounded-2xl border-2 border-primary/40 bg-primary/5 p-6 text-center">
            <Award className="mx-auto size-9 text-primary" />
            <p className="mt-2 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
              ZeroGrid Homes Certificate of Completion
            </p>
            <p className="mt-2 text-2xl font-bold text-foreground">{attempt.repName}</p>
            <p className="mt-1 text-sm font-medium text-foreground/90">{course.title}</p>
            <p className="mt-2 text-xs text-muted-foreground">
              Score {attempt.scorePercent}% · {formatDate(attempt.submittedAt)} · Attempt #
              {attempt.attemptNumber}
            </p>
          </div>
        ) : (
          <div className="rounded-xl border-l-4 border-amber-500 bg-amber-500/10 p-4 text-sm print:hidden">
            <p className="font-semibold text-foreground">Next step: review and retake</p>
            <p className="mt-1 text-muted-foreground">
              Your module progress has been reset so you can review the training before unlocking a
              fresh 20-question quiz.
            </p>
          </div>
        )}

        <div>
          <h3 className="mb-3 text-sm font-semibold text-foreground">Score by topic</h3>
          <div className="grid gap-2 sm:grid-cols-2">
            {attempt.moduleResults.map((mod) => (
              <div
                key={mod.moduleId}
                className="flex items-center justify-between rounded-lg border px-3 py-2 text-sm"
              >
                <span className="truncate pr-2 text-foreground/90">{mod.title}</span>
                <span className="shrink-0 font-semibold tabular-nums">
                  {mod.correct}/{mod.total}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-3 print:hidden">
          <h3 className="text-sm font-semibold text-foreground">Question review</h3>
          {attempt.questions.map((q) => (
            <div
              key={q.questionId}
              className={cn(
                "rounded-xl border border-l-4 p-4 text-sm",
                q.isCorrect ? "border-l-emerald-500" : "border-l-destructive",
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">
                  {q.questionId} · {q.moduleTitle}
                </span>
                <Badge
                  variant="secondary"
                  className={cn(
                    q.isCorrect
                      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                      : "bg-destructive/15 text-destructive",
                  )}
                >
                  {q.isCorrect ? (
                    <>
                      <CheckCircle2 className="mr-1 size-3" /> Correct
                    </>
                  ) : (
                    <>
                      <XCircle className="mr-1 size-3" /> Missed
                    </>
                  )}
                </Badge>
              </div>
              <p className="mt-1.5 font-medium text-foreground">{q.prompt}</p>
              {!q.isCorrect && (
                <p className="mt-1 text-xs text-destructive">Your answer: {q.selectedAnswer}</p>
              )}
              <p className="mt-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                Correct answer: {q.correctAnswer}
              </p>
              <p className="mt-1.5 text-xs text-muted-foreground">{q.explanation}</p>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap gap-3 pt-2 print:hidden">
          {!attempt.passed && (
            <Button onClick={onReviewCourse}>
              <RotateCcw className="size-4" /> Restart Training
            </Button>
          )}
          <Button variant="outline" onClick={onBackToOverview}>
            Back to Course
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
