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
import { LoadingSpinner } from "@/components/ui/loading-spinner";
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
import { SectionSelect } from "@/components/ui/section-select";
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
  const { activeOrg, session } = useWorkspace();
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

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-5 pb-20 sm:px-7 sm:py-7">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b pb-4 print:hidden">
        <div>
          <h1 className="font-display text-3xl tracking-tight">Training</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Mass Save certification courses and quizzes for {repName} in {activeOrg.name}.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="gap-1.5">
            <GraduationCap className="size-3.5" />
            {
              TRAINING_COURSES.filter((c) => (progressByCourseId.get(c.id)?.passesCount ?? 0) > 0)
                .length
            }
            /{TRAINING_COURSES.length} Certified
          </Badge>
        </div>
      </header>

      {overview.isPending && (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <LoadingSpinner /> Loading your training progress…
        </p>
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
        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-5">
          <SectionSelect
            label="Training sections"
            value={activeTab}
            onChange={setActiveTab}
            className="sm:hidden print:hidden"
          >
            <option value="courses">Courses</option>
            <option value="attempts">My Attempts ({allMyAttempts.length})</option>
            {canViewTeam && <option value="team">Team Progress</option>}
          </SectionSelect>
          <TabsList aria-label="Training sections" className="hidden sm:inline-flex print:hidden">
            <TabsTrigger value="courses" className="gap-1.5">
              <BookOpen className="size-4" /> Courses
            </TabsTrigger>
            <TabsTrigger value="attempts" className="gap-1.5">
              <History className="size-4" /> My Attempts ({allMyAttempts.length})
            </TabsTrigger>
            {canViewTeam && (
              <TabsTrigger value="team" className="gap-1.5">
                <Users className="size-4" /> Team Progress
              </TabsTrigger>
            )}
          </TabsList>

          <TabsContent value="courses" className="space-y-4">
            <div className="grid gap-5 md:grid-cols-2">
              {TRAINING_COURSES.map((course) => {
                const prog = progressByCourseId.get(course.id);
                const viewedCount = course.modules.filter(
                  (m) => prog?.viewedModules[m.id] === true,
                ).length;
                const percentComplete = Math.round((viewedCount / course.modules.length) * 100);
                const passed = (prog?.passesCount ?? 0) > 0;
                const hasActiveQuiz = Boolean(prog?.activeQuiz);

                return (
                  <Card key={course.id} className="flex flex-col justify-between">
                    <CardHeader>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Badge variant="outline">v{course.version}</Badge>
                        {passed ? (
                          <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="mr-1 size-3.5" /> Passed (
                            {prog?.bestScorePercent}%)
                          </Badge>
                        ) : hasActiveQuiz ? (
                          <Badge className="bg-primary/15 text-primary">Quiz in progress</Badge>
                        ) : viewedCount > 0 ? (
                          <Badge variant="secondary">
                            {viewedCount}/{course.modules.length} modules
                          </Badge>
                        ) : (
                          <Badge variant="secondary">Not started</Badge>
                        )}
                      </div>
                      <CardTitle className="mt-2 text-xl">{course.title}</CardTitle>
                      <CardDescription>{course.description}</CardDescription>
                    </CardHeader>

                    <CardContent className="space-y-4">
                      <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                        <span className="flex items-center gap-1">
                          <BookOpen className="size-3.5" /> {course.modules.length} modules
                        </span>
                        <span className="flex items-center gap-1">
                          <Award className="size-3.5" /> {course.questionsPerAttempt} questions ·{" "}
                          {course.passPercent}% pass
                        </span>
                        <span className="flex items-center gap-1">
                          <Clock className="size-3.5" /> ~{course.estimatedMinutes} min
                        </span>
                      </div>

                      <div>
                        <div className="mb-1 flex items-center justify-between text-xs">
                          <span className="text-muted-foreground">Module progress</span>
                          <span className="font-medium tabular-nums">{percentComplete}%</span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full bg-primary transition-all duration-300"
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

                      <Button className="w-full" onClick={() => setSelectedCourseId(course.id)}>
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
                    <Card key={attempt.id}>
                      <CardContent className="flex flex-wrap items-center justify-between gap-4 py-4">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-semibold text-foreground">
                              {course?.shortTitle ?? attempt.courseId}
                            </p>
                            <Badge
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
                          size="sm"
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
