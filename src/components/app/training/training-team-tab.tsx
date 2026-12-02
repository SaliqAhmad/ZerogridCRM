import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, Eye, Search, Users, X } from "lucide-react";
import { getTeamTrainingSummary, type TeamMemberTrainingRow } from "@/lib/training.functions";
import { TRAINING_COURSES, getTrainingCourse } from "@/lib/training-courses";
import { formatDate } from "@/lib/active-org";
import { countLabel } from "@/lib/count-label";
import { userErrorMessage } from "@/lib/user-error";
import { cn } from "@/lib/utils";
import { ProfileAvatar } from "@/components/app/profile-avatar";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  TrainingInspectDialog,
  type InspectableTrainingMember,
} from "@/components/app/training/training-inspect-dialog";

type FilterStatus = "all" | "certified" | "in_progress" | "not_started";

function toInspectable(member: TeamMemberTrainingRow): InspectableTrainingMember {
  return {
    name: member.name,
    subtitle: `${member.email} · ${member.roleName}`,
    summary: {
      courses: member.courses,
      certifiedCourses: TRAINING_COURSES.filter((c) => member.courses[c.id]?.passed).length,
      totalCourses: TRAINING_COURSES.length,
      totalAttempts: member.totalAttempts,
      totalPasses: member.totalPasses,
      recentAttempts: member.recentAttempts,
    },
  };
}

export function TrainingTeamTab({ orgId }: { orgId: string }) {
  const fetchTeam = useServerFn(getTeamTrainingSummary);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<FilterStatus>("all");
  const [inspectMember, setInspectMember] = useState<InspectableTrainingMember | null>(null);

  const query = useQuery({
    queryKey: ["training-team", orgId],
    queryFn: () => fetchTeam({ data: { orgId } }),
    staleTime: 30_000,
    retry: false,
  });

  const members = useMemo(() => query.data?.members ?? [], [query.data?.members]);
  const topicStats = query.data?.topicStats ?? [];

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return members.filter((member) => {
      if (q) {
        const matchesText =
          member.name.toLowerCase().includes(q) ||
          member.email.toLowerCase().includes(q) ||
          member.roleName.toLowerCase().includes(q);
        if (!matchesText) return false;
      }

      const allPassed = TRAINING_COURSES.every((c) => member.courses[c.id]?.passed);
      const anyActivity = TRAINING_COURSES.some((c) => {
        const st = member.courses[c.id];
        return st && (st.modulesCompleted > 0 || st.attemptsCount > 0);
      });

      if (statusFilter === "certified") return allPassed;
      if (statusFilter === "in_progress") return anyActivity && !allPassed;
      if (statusFilter === "not_started") return !anyActivity;
      return true;
    });
  }, [members, search, statusFilter]);

  const fullyCertifiedCount = members.filter((m) =>
    TRAINING_COURSES.every((c) => m.courses[c.id]?.passed),
  ).length;
  const totalAttempts = members.reduce((sum, m) => sum + m.totalAttempts, 0);
  const totalPasses = members.reduce((sum, m) => sum + m.totalPasses, 0);
  const passRate = totalAttempts > 0 ? Math.round((totalPasses / totalAttempts) * 100) : null;

  if (query.isPending) {
    return (
      <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
        <LoadingSpinner /> Loading team training progress…
      </div>
    );
  }

  if (query.isError) {
    return (
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-3 py-6">
          <p className="text-sm text-destructive">
            {userErrorMessage(query.error, "Could not load team training data.")}
          </p>
          <Button variant="outline" onClick={() => void query.refetch()}>
            Try again
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (query.data?.unavailable) {
    return (
      <Card>
        <CardContent className="py-6 text-sm text-muted-foreground">
          Team training tracking will appear once database migration{" "}
          <code className="rounded bg-muted px-1.5 py-0.5 text-xs">0055_training.sql</code> is
          applied in Supabase.
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Active Workspace Members</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{members.length}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Fully Certified (All Courses)</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {fullyCertifiedCount}/{members.length}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Quiz Attempts Logged</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{totalAttempts}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Team Pass Rate</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {passRate !== null ? `${passRate}%` : "—"}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:max-w-xs">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search team members…"
            className="bg-card pr-9 pl-9 [&::-webkit-search-cancel-button]:hidden"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              className="absolute top-1/2 right-2.5 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              aria-label="Clear search"
            >
              <X className="size-4" />
            </button>
          )}
        </div>

        <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as FilterStatus)}>
          <SelectTrigger className="w-full bg-card sm:w-48">
            <SelectValue placeholder="Filter status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All members</SelectItem>
            <SelectItem value="certified">Fully certified</SelectItem>
            <SelectItem value="in_progress">In progress</SelectItem>
            <SelectItem value="not_started">Not started</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">Member Certification Matrix</CardTitle>
              <CardDescription>
                Showing {filteredMembers.length}{" "}
                {countLabel(filteredMembers.length, "member", "members")}
              </CardDescription>
            </div>
            <Users className="size-4 text-muted-foreground" />
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Member</TableHead>
                  <TableHead>Role</TableHead>
                  {TRAINING_COURSES.map((course) => (
                    <TableHead key={course.id}>{course.shortTitle}</TableHead>
                  ))}
                  <TableHead className="text-right">Attempts</TableHead>
                  <TableHead className="text-right">Details</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredMembers.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={4 + TRAINING_COURSES.length}
                      className="py-8 text-center text-sm text-muted-foreground"
                    >
                      No team members match your filter.
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredMembers.map((member) => (
                    <TableRow key={member.userId}>
                      <TableCell>
                        <div className="flex items-center gap-2.5">
                          <ProfileAvatar name={member.name} path={member.avatarPath} />
                          <div className="min-w-0">
                            <p className="truncate font-medium text-foreground">{member.name}</p>
                            <p className="truncate text-xs text-muted-foreground">{member.email}</p>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className={cn("text-xs", member.roleColor)}>
                          {member.roleName}
                        </Badge>
                      </TableCell>
                      {TRAINING_COURSES.map((course) => {
                        const st = member.courses[course.id];
                        if (!st) return <TableCell key={course.id}>—</TableCell>;
                        return (
                          <TableCell key={course.id}>
                            {st.passed ? (
                              <div className="space-y-0.5">
                                <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
                                  <CheckCircle2 className="mr-1 size-3" /> Passed (
                                  {st.bestScorePercent}
                                  %)
                                </Badge>
                                {st.lastSubmittedAt && (
                                  <p className="text-[11px] text-muted-foreground">
                                    {formatDate(st.lastSubmittedAt)}
                                  </p>
                                )}
                              </div>
                            ) : st.attemptsCount > 0 ? (
                              <div className="space-y-0.5">
                                <Badge
                                  variant="secondary"
                                  className="bg-amber-500/15 text-amber-700 dark:text-amber-400"
                                >
                                  Last: {st.latestScorePercent}%
                                </Badge>
                                <p className="text-[11px] text-muted-foreground">
                                  {st.modulesCompleted}/{st.modulesTotal} modules
                                </p>
                              </div>
                            ) : st.modulesCompleted > 0 ? (
                              <Badge variant="secondary">
                                {st.modulesCompleted}/{st.modulesTotal} modules
                              </Badge>
                            ) : (
                              <span className="text-xs text-muted-foreground">Not started</span>
                            )}
                          </TableCell>
                        );
                      })}
                      <TableCell className="text-right tabular-nums">
                        {member.totalAttempts}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setInspectMember(toInspectable(member))}
                        >
                          <Eye className="size-4" /> Inspect
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {topicStats.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Topic Accuracy Across Team Attempts</CardTitle>
            <CardDescription>
              Ordered from lowest to highest accuracy so managers can spot coaching opportunities.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {topicStats.map((topic) => {
                const course = getTrainingCourse(topic.courseId);
                return (
                  <div
                    key={`${topic.courseId}:${topic.moduleId}`}
                    className="rounded-xl border p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-xs text-muted-foreground">
                          {course?.shortTitle ?? topic.courseId}
                        </p>
                        <p className="truncate text-sm font-medium text-foreground">
                          {topic.moduleTitle}
                        </p>
                      </div>
                      <span
                        className={cn(
                          "shrink-0 text-sm font-semibold tabular-nums",
                          topic.accuracyPercent >= 80
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-amber-600 dark:text-amber-400",
                        )}
                      >
                        {topic.accuracyPercent}%
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className={cn(
                          "h-full rounded-full",
                          topic.accuracyPercent >= 80 ? "bg-emerald-500" : "bg-amber-500",
                        )}
                        style={{ width: `${topic.accuracyPercent}%` }}
                      />
                    </div>
                    <p className="mt-1.5 text-xs text-muted-foreground">
                      {topic.correct}/{topic.total} questions answered correctly
                    </p>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      <TrainingInspectDialog member={inspectMember} onClose={() => setInspectMember(null)} />
    </div>
  );
}
