import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { TRAINING_COURSES } from "./training-courses";
import type {
  CourseTopicStat,
  MemberCourseTrainingStatus,
  MemberTrainingSummary,
  TrainingAttemptSummary,
  TrainingModuleResult,
  TrainingQuestionResult,
} from "./training-types";

export function isTrainingTableMissing(
  error: { code?: string; message?: string } | null | undefined,
): boolean {
  if (!error) return false;
  if (error.code === "PGRST205" || error.code === "42P01") return true;
  return /training_progress|training_attempts|schema cache|does not exist/i.test(
    error.message ?? "",
  );
}

export function mapTrainingAttemptRow(row: Record<string, unknown>): TrainingAttemptSummary {
  return {
    id: String(row["id"]),
    courseId: String(row["course_id"]),
    courseVersion: String(row["course_version"]),
    repName: String(row["rep_name"] ?? ""),
    repEmail: String(row["rep_email"] ?? ""),
    startedAt: String(row["started_at"]),
    submittedAt: String(row["submitted_at"] ?? row["started_at"]),
    durationSeconds: Number(row["duration_seconds"] ?? 0),
    attemptNumber: Number(row["attempt_number"] ?? 1),
    passCountToDate: Number(row["pass_count_to_date"] ?? 0),
    scoreCorrect: Number(row["score_correct"] ?? 0),
    scoreTotal: Number(row["score_total"] ?? 0),
    scorePercent: Number(row["score_percent"] ?? 0),
    passPercent: Number(row["pass_percent"] ?? 80),
    passed: Boolean(row["passed"]),
    moduleResults: Array.isArray(row["module_results"])
      ? (row["module_results"] as TrainingModuleResult[])
      : [],
    questions: Array.isArray(row["questions"])
      ? (row["questions"] as TrainingQuestionResult[])
      : [],
  };
}

type TrainingRow = Record<string, unknown>;

function groupTrainingRows(rows: TrainingRow[]) {
  const byMember = new Map<string, TrainingRow[]>();
  for (const row of rows) {
    const userId = row["user_id"];
    if (typeof userId !== "string") continue;
    const memberRows = byMember.get(userId);
    if (memberRows) memberRows.push(row);
    else byMember.set(userId, [row]);
  }
  return byMember;
}

function buildMemberTrainingSummary(
  progressRows: TrainingRow[],
  attemptRows: TrainingRow[],
): MemberTrainingSummary {
  const userAttempts = attemptRows.map(mapTrainingAttemptRow);

  const courses: Record<string, MemberCourseTrainingStatus> = {};
  let certifiedCourses = 0;

  for (const course of TRAINING_COURSES) {
    const prog = progressRows.find(
      (p) => p["course_id"] === course.id && p["course_version"] === course.version,
    );
    const viewed = (prog?.["viewed_modules"] as Record<string, boolean> | null) ?? {};
    const reviewModules = Array.isArray(prog?.["review_modules"])
      ? (prog["review_modules"] as string[])
      : [];
    const modulesCompleted = course.modules.filter((m) => viewed[m.id] === true).length;

    const attempts = userAttempts.filter((a) => a.courseId === course.id);
    const passesCount = attempts.filter((a) => a.passed).length;
    const passed = passesCount > 0;
    if (passed) certifiedCourses += 1;

    courses[course.id] = {
      courseId: course.id,
      modulesCompleted,
      modulesTotal: course.modules.length,
      reviewRequired: reviewModules.length > 0,
      attemptsCount: attempts.length,
      passesCount,
      bestScorePercent:
        attempts.length > 0 ? Math.max(...attempts.map((a) => a.scorePercent)) : null,
      latestScorePercent: attempts[0]?.scorePercent ?? null,
      lastSubmittedAt: attempts[0]?.submittedAt ?? null,
      passed,
    };
  }

  return {
    courses,
    certifiedCourses,
    totalCourses: TRAINING_COURSES.length,
    totalAttempts: userAttempts.length,
    totalPasses: userAttempts.filter((a) => a.passed).length,
    recentAttempts: userAttempts.slice(0, 10),
  };
}

function emptyTrainingSummaries(unavailable: boolean) {
  return {
    unavailable,
    memberSummary: () => buildMemberTrainingSummary([], []),
    topicStats: [],
  };
}

export async function loadOrgTrainingSummaries(
  orgId: string,
  userIds?: string[],
): Promise<{
  unavailable: boolean;
  memberSummary: (userId: string) => MemberTrainingSummary;
  topicStats: CourseTopicStat[];
}> {
  if (userIds && userIds.length === 0) {
    return emptyTrainingSummaries(false);
  }

  const admin = getSupabaseAdmin();
  let progressQuery = admin
    .from("training_progress")
    .select("user_id, course_id, course_version, viewed_modules, review_modules")
    .eq("org_id", orgId);
  let attemptsQuery = admin
    .from("training_attempts")
    .select(
      "id, user_id, course_id, course_version, rep_name, rep_email, started_at, submitted_at, duration_seconds, attempt_number, pass_count_to_date, score_correct, score_total, score_percent, pass_percent, passed, module_results, questions",
    )
    .eq("org_id", orgId)
    .eq("status", "submitted")
    .order("submitted_at", { ascending: false });

  if (userIds) {
    progressQuery = progressQuery.in("user_id", userIds);
    attemptsQuery = attemptsQuery.in("user_id", userIds);
  }

  const [progressRes, attemptsRes] = await Promise.all([progressQuery, attemptsQuery]);

  if (isTrainingTableMissing(progressRes.error) || isTrainingTableMissing(attemptsRes.error)) {
    return emptyTrainingSummaries(true);
  }
  if (progressRes.error) throw new Error("Could not load team training progress.");
  if (attemptsRes.error) throw new Error("Could not load team quiz attempts.");

  const progressByMember = groupTrainingRows(progressRes.data ?? []);
  const attemptRows: TrainingRow[] = attemptsRes.data ?? [];
  const attemptsByMember = groupTrainingRows(attemptRows);

  const topicMap = new Map<
    string,
    { courseId: string; moduleId: string; moduleTitle: string; correct: number; total: number }
  >();
  for (const row of attemptRows) {
    const courseId = String(row["course_id"]);
    const modResults = Array.isArray(row["module_results"])
      ? (row["module_results"] as TrainingModuleResult[])
      : [];
    for (const mr of modResults) {
      const key = `${courseId}:${mr.moduleId}`;
      const existing = topicMap.get(key) ?? {
        courseId,
        moduleId: mr.moduleId,
        moduleTitle: mr.title,
        correct: 0,
        total: 0,
      };
      existing.correct += Number(mr.correct ?? 0);
      existing.total += Number(mr.total ?? 0);
      topicMap.set(key, existing);
    }
  }

  const topicStats: CourseTopicStat[] = [...topicMap.values()]
    .map((item) => ({
      ...item,
      accuracyPercent: item.total > 0 ? Math.round((item.correct / item.total) * 100) : 0,
    }))
    .sort((a, b) => a.accuracyPercent - b.accuracyPercent);

  return {
    unavailable: false,
    memberSummary: (userId) =>
      buildMemberTrainingSummary(
        progressByMember.get(userId) ?? [],
        attemptsByMember.get(userId) ?? [],
      ),
    topicStats,
  };
}
