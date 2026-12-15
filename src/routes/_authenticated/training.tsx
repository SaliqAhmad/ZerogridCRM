import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  Clock,
  GraduationCap,
  MessagesSquare,
  ReceiptText,
  History,
  Users,
} from "lucide-react";
import { useWorkspace } from "@/components/app/workspace";
import { TRAINING_COURSES, getTrainingCourse } from "@/lib/training-courses";
import {
  getTrainingOverview,
  type CourseProgressState,
  type TrainingAttemptSummary,
} from "@/lib/training.functions";
import { formatDate } from "@/lib/active-org";
import { countLabel } from "@/lib/count-label";
import { userErrorMessage } from "@/lib/user-error";
import { cn } from "@/lib/utils";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  TrainingAttemptResultCard,
  TrainingCoursePlayer,
} from "@/components/app/training/training-course-player";
import { TrainingTeamTab } from "@/components/app/training/training-team-tab";

export const Route = createFileRoute("/_authenticated/training")({
  head: () => ({
    meta: [
      { title: "Training — ZeroGrid CRM" },
      { name: "description", content: "ZeroGrid Homes Mass Save and Heat Pump sales training." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: function TrainingRoute() {
    const { activeOrg } = useWorkspace();
    return <TrainingPage key={activeOrg.org_id} orgId={activeOrg.org_id} />;
  },
});

function TrainingPage({ orgId }: { orgId: string }) {
  const { session } = useWorkspace();
  const fetchOverview = useServerFn(getTrainingOverview);
  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState("courses");
  const [reviewAttempt, setReviewAttempt] = useState<TrainingAttemptSummary | null>(null);

  const overview = useQuery({
    queryKey: ["training-overview", orgId],
    queryFn: () => fetchOverview({ data: { orgId } }),
    staleTime: 30_000,
    retry: false,
  });

  const data = overview.data;
  const repName = data?.rep.name || session.fullName || session.email;
  const repEmail = data?.rep.email || session.email;
  const canViewTeam = data?.canViewTeam ?? false;

  const progressByCourseId = new Map<string, CourseProgressState>(
    (data?.courses ?? []).map((c) => [c.courseId, c]),
  );

  const selectedCourse = selectedCourseId ? getTrainingCourse(selectedCourseId) : undefined;
  const selectedProgress = selectedCourse
    ? (progressByCourseId.get(selectedCourse.id) ?? {
        courseId: selectedCourse.id,
        courseVersion: selectedCourse.version,
        viewedModules: {},
        reviewModules: [],
        attemptsCount: 0,
        passesCount: 0,
        bestScorePercent: null,
        latestAttempt: null,
        attempts: [],
        activeQuiz: null,
      })
    : undefined;

  const allMyAttempts = (data?.courses ?? [])
    .flatMap((c) => c.attempts)
    .sort((a, b) => Date.parse(b.submittedAt) - Date.parse(a.submittedAt));

  const certified = TRAINING_COURSES.filter(
    (course) => (progressByCourseId.get(course.id)?.passesCount ?? 0) > 0,
  ).length;

  return (
    <div className="mx-auto max-w-6xl space-y-5 px-4 pt-5 pb-20 sm:px-7 sm:py-7">
      <header className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <h1 className="font-display text-3xl tracking-tight">Training</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Mass Save courses, quizzes and certificates
          </p>
        </div>
        {data && !data.unavailable && (
          <div className="flex items-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm">
            <GraduationCap className="size-5 text-primary" aria-hidden="true" />
            <span>
              <strong className="tabular-nums">
                {certified} of {TRAINING_COURSES.length}
              </strong>{" "}
              certified
            </span>
          </div>
        )}
      </header>

      {overview.isPending && (
        <SkeletonRegion message="Loading training progress">
          <Skeleton className="mb-5 h-11 w-full sm:w-96" />
          <div className="grid gap-5 lg:grid-cols-2">
            {TRAINING_COURSES.map((course) => (
              <Card key={course.id} className="space-y-5 p-5 shadow-sm">
                <Skeleton className="size-10" />
                <Skeleton className="h-6 w-3/4" />
                <Skeleton className="h-16" />
                <Skeleton className="h-2" />
                <Skeleton className="h-11" />
              </Card>
            ))}
          </div>
        </SkeletonRegion>
      )}

      {overview.isError && (
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-3 py-5">
            <p role="alert" className="text-sm text-destructive">
              {userErrorMessage(overview.error, "We couldn't load training progress. Try again.")}
            </p>
            <Button variant="outline" onClick={() => void overview.refetch()}>
              Try again
            </Button>
          </CardContent>
        </Card>
      )}

      {data?.unavailable && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm print:hidden">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <div>
            <p className="font-semibold text-foreground">Training database migration pending</p>
            <p className="mt-0.5 text-muted-foreground">
              You can read all training modules right now. To save progress, take graded quizzes,
              and track team certifications, run{" "}
              <code className="rounded bg-background/70 px-1.5 py-0.5 text-xs">
                db/migrations/0055_training.sql
              </code>{" "}
              in your Supabase SQL Editor.
            </p>
          </div>
        </div>
      )}

      {selectedCourse && selectedProgress ? (
        <TrainingCoursePlayer
          key={selectedCourse.id}
          orgId={orgId}
          repName={repName}
          repEmail={repEmail}
          course={selectedCourse}
          progress={selectedProgress}
          unavailable={data?.unavailable ?? false}
          onBackToCatalog={() => setSelectedCourseId(null)}
        />
      ) : (
        data && (
          <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-5">
            <TabsList
              aria-label="Training sections"
              className="flex w-full flex-nowrap justify-start rounded-none border-b bg-transparent p-0 md:h-auto md:justify-start print:hidden"
            >
              {[
                { value: "courses", label: "Courses", icon: BookOpen },
                { value: "attempts", label: "My attempts", icon: History },
                ...(canViewTeam ? [{ value: "team", label: "Team progress", icon: Users }] : []),
              ].map(({ value, label, icon: Icon }) => (
                <TabsTrigger
                  key={value}
                  value={value}
                  className="min-h-11 flex-1 gap-2 rounded-none border-b-2 border-transparent px-1 text-xs data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none sm:flex-none sm:px-4 sm:text-sm"
                >
                  <Icon className="hidden size-4 sm:block" aria-hidden="true" />
                  {label}
                  {value === "attempts" && allMyAttempts.length > 0 && (
                    <span className="hidden rounded-full bg-muted px-2 text-xs tabular-nums sm:inline">
                      {allMyAttempts.length}
                    </span>
                  )}
                </TabsTrigger>
              ))}
            </TabsList>

            <TabsContent value="courses" className="space-y-4">
              <div className="grid gap-5 lg:grid-cols-2">
                {TRAINING_COURSES.map((course) => {
                  const prog = progressByCourseId.get(course.id);
                  const viewedCount = course.modules.filter(
                    (m) => prog?.viewedModules[m.id] === true,
                  ).length;
                  const percentComplete = Math.round((viewedCount / course.modules.length) * 100);
                  const passed = (prog?.passesCount ?? 0) > 0;
                  const hasActiveQuiz = Boolean(prog?.activeQuiz);

                  const CourseIcon =
                    course.id === "heat-pump-value-proposition" ? MessagesSquare : ReceiptText;
                  return (
                    <Card
                      key={course.id}
                      className="flex min-w-0 flex-col overflow-hidden rounded-2xl shadow-sm"
                    >
                      <CardHeader className="flex-1 space-y-3 p-5 sm:p-6">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="flex items-center gap-2 text-xs text-muted-foreground">
                            <span className="grid size-10 place-items-center rounded-xl bg-primary text-accent">
                              <CourseIcon className="size-5" aria-hidden="true" />
                            </span>
                            v{course.version}
                          </span>
                          <Badge
                            variant="outline"
                            className={cn(
                              "gap-1 border-0 px-2.5 py-1 shadow-none",
                              passed
                                ? "bg-brand-soft text-primary"
                                : hasActiveQuiz || viewedCount
                                  ? "bg-primary text-primary-foreground"
                                  : "bg-muted text-muted-foreground",
                            )}
                          >
                            {passed ? (
                              <>
                                <CheckCircle2 className="size-3.5" /> Certified
                                {prog?.bestScorePercent != null && ` · ${prog.bestScorePercent}%`}
                              </>
                            ) : hasActiveQuiz ? (
                              "Quiz in progress"
                            ) : viewedCount ? (
                              "In progress"
                            ) : (
                              "Not started"
                            )}
                          </Badge>
                        </div>
                        <CardTitle className="text-balance text-xl leading-snug">
                          {course.title}
                        </CardTitle>
                        <CardDescription className="flex-1 leading-relaxed">
                          {course.description}
                        </CardDescription>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
                          <span className="flex items-center gap-1.5">
                            <Clock className="size-3.5" /> ~{course.estimatedMinutes} min
                          </span>
                          <span className="flex items-center gap-1.5">
                            <Award className="size-3.5" /> {course.questionsPerAttempt} questions ·{" "}
                            {course.passPercent}% to pass
                          </span>
                        </div>
                      </CardHeader>

                      <CardContent className="space-y-4 border-t bg-background/40 p-5 sm:px-6">
                        <div>
                          <div className="mb-2 flex items-center justify-between text-xs font-medium tabular-nums">
                            <span>
                              {viewedCount} of {course.modules.length} modules viewed
                            </span>
                            <span>{percentComplete}%</span>
                          </div>
                          <div
                            className="h-1.5 overflow-hidden rounded-full bg-muted"
                            aria-hidden="true"
                          >
                            <div
                              className="h-full rounded-full bg-primary motion-safe:transition-[width]"
                              style={{ width: `${percentComplete}%` }}
                            />
                          </div>
                        </div>

                        {prog && prog.attemptsCount > 0 && (
                          <p className="text-xs text-muted-foreground">
                            {prog.attemptsCount}{" "}
                            {countLabel(prog.attemptsCount, "attempt", "attempts")} · Last score:{" "}
                            <span className="font-medium text-foreground">
                              {prog.latestAttempt?.scorePercent}%
                            </span>
                          </p>
                        )}

                        <Button
                          className="h-auto min-h-11 w-full rounded-lg"
                          onClick={() => setSelectedCourseId(course.id)}
                        >
                          {hasActiveQuiz
                            ? "Resume Quiz"
                            : passed
                              ? "Review Course & Certificate"
                              : viewedCount > 0
                                ? "Continue Training"
                                : "Start Training"}
                          <ArrowRight className="size-4" />
                        </Button>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            </TabsContent>

            <TabsContent value="attempts" className="space-y-4">
              {allMyAttempts.length === 0 ? (
                <Card>
                  <CardContent className="space-y-3 py-8 text-center text-sm text-muted-foreground">
                    <History className="mx-auto size-6" aria-hidden="true" />
                    <h2 className="font-semibold text-foreground">No quiz attempts yet</h2>
                    <p>Complete a course’s modules to unlock its certification quiz.</p>
                    <Button
                      variant="outline"
                      className="min-h-11"
                      onClick={() => setActiveTab("courses")}
                    >
                      Browse courses
                    </Button>
                  </CardContent>
                </Card>
              ) : (
                <div className="space-y-3">
                  {allMyAttempts.map((attempt) => {
                    const course = getTrainingCourse(attempt.courseId);
                    return (
                      <Card key={attempt.id} className="shadow-sm">
                        <CardContent className="flex flex-wrap items-center justify-between gap-4 p-4 sm:px-6">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="font-semibold text-foreground">
                                {course?.shortTitle ?? attempt.courseId}
                              </p>
                              <Badge
                                variant="outline"
                                className={cn(
                                  attempt.passed
                                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                                    : "bg-destructive/15 text-destructive",
                                )}
                              >
                                {attempt.scorePercent}% · {attempt.passed ? "Passed" : "Not passed"}
                              </Badge>
                            </div>
                            <p className="text-xs text-muted-foreground">
                              Attempt #{attempt.attemptNumber} · {formatDate(attempt.submittedAt)} ·{" "}
                              {attempt.scoreCorrect}/{attempt.scoreTotal} correct
                            </p>
                          </div>
                          <Button
                            variant="outline"
                            className="min-h-11 max-sm:w-full"
                            onClick={() => setReviewAttempt(attempt)}
                          >
                            Review answers
                          </Button>
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              )}
            </TabsContent>

            {canViewTeam && (
              <TabsContent value="team">
                <TrainingTeamTab orgId={orgId} />
              </TabsContent>
            )}
          </Tabs>
        )
      )}

      {/* Attempt Review Dialog */}
      <Dialog
        open={reviewAttempt !== null}
        onOpenChange={(open) => !open && setReviewAttempt(null)}
      >
        <DialogContent className="max-h-[88vh] max-w-3xl overflow-y-auto">
          {reviewAttempt && (
            <>
              <DialogHeader>
                <DialogTitle>
                  {getTrainingCourse(reviewAttempt.courseId)?.title ?? reviewAttempt.courseId}
                </DialogTitle>
                <DialogDescription>
                  Attempt #{reviewAttempt.attemptNumber} submitted{" "}
                  {formatDate(reviewAttempt.submittedAt)}
                </DialogDescription>
              </DialogHeader>
              <TrainingAttemptResultCard
                course={getTrainingCourse(reviewAttempt.courseId) ?? TRAINING_COURSES[0]!}
                attempt={reviewAttempt}
                onReviewCourse={() => {
                  const id = reviewAttempt.courseId;
                  setReviewAttempt(null);
                  setActiveTab("courses");
                  setSelectedCourseId(id);
                }}
                onBackToOverview={() => setReviewAttempt(null)}
              />
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
