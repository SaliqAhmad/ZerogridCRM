import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { requireOrgMembership } from "@/lib/org.server";
import { getOrgAccessConfig } from "@/lib/roles.server";
import { DEFAULT_ROLES, WORKSPACE_DEVELOPER_ROLE_NAME } from "@/lib/permissions";
import { isWorkspaceDev } from "@/lib/super-admin.server";
import { crmUuid } from "@/lib/validation";
import { TRAINING_COURSES, getTrainingCourse } from "@/lib/training-courses";
import {
  drawQuizQuestions,
  getCourseQuestionPool,
  gradeQuizAttempt,
  type AssignedQuizItem,
} from "@/lib/training-bank.server";
import {
  buildMemberTrainingSummary,
  isTrainingTableMissing,
  loadOrgTrainingSummaries,
  mapTrainingAttemptRow,
} from "@/lib/training-summary.server";
import type {
  ActiveQuizSession,
  CourseProgressState,
  CourseTopicStat,
  MemberCourseTrainingStatus,
  QuizChoiceForClient,
  QuizQuestionForClient,
  TrainingAttemptSummary,
} from "@/lib/training-types";

export type {
  ActiveQuizSession,
  CourseProgressState,
  CourseTopicStat,
  MemberCourseTrainingStatus as TeamMemberCourseStatus,
  QuizChoiceForClient,
  QuizQuestionForClient,
  TrainingAttemptSummary,
};

export type TrainingOverviewResponse = {
  unavailable: boolean;
  canViewTeam: boolean;
  rep: {
    userId: string;
    name: string;
    email: string;
  };
  courses: CourseProgressState[];
};

export type TeamMemberTrainingRow = {
  userId: string;
  name: string;
  email: string;
  avatarPath: string | null;
  roleName: string;
  roleColor?: string | undefined;
  courses: Record<string, MemberCourseTrainingStatus>;
  totalAttempts: number;
  totalPasses: number;
  recentAttempts: TrainingAttemptSummary[];
};

export type TeamTrainingSummaryResponse = {
  unavailable: boolean;
  members: TeamMemberTrainingRow[];
  topicStats: CourseTopicStat[];
};

function toClientQuestions(
  courseId: string,
  assigned: AssignedQuizItem[],
): QuizQuestionForClient[] {
  const course = getTrainingCourse(courseId);
  const pool = getCourseQuestionPool(courseId);
  if (!course) throw new Error(`Unknown course: ${courseId}`);
  const byId = new Map(pool.map((q) => [q.id, q]));
  const modTitleById = new Map(course.modules.map((m) => [m.id, m.title]));

  return assigned.map((item) => {
    const q = byId.get(item.questionId);
    if (!q) throw new Error(`Question ${item.questionId} missing from pool`);
    const order =
      Array.isArray(item.optionOrder) && item.optionOrder.length === 4
        ? item.optionOrder
        : [0, 1, 2, 3];
    return {
      questionId: q.id,
      moduleId: q.moduleId,
      moduleTitle: modTitleById.get(q.moduleId) ?? q.moduleId,
      prompt: q.prompt,
      choices: order.map((idx) => ({
        index: idx,
        label: q.options[idx] ?? "",
      })),
    };
  });
}

async function resolveRepIdentity(userId: string, fallbackEmail: string) {
  const admin = getSupabaseAdmin();
  const { data: profile } = await admin
    .from("profiles")
    .select("full_name, email")
    .eq("id", userId)
    .maybeSingle();
  const email = (profile?.["email"] as string | null)?.trim() || fallbackEmail;
  const name = (profile?.["full_name"] as string | null)?.trim() || email;
  return { userId, name, email };
}

function emptyOverview(
  rep: { userId: string; name: string; email: string },
  canViewTeam: boolean,
  unavailable: boolean,
): TrainingOverviewResponse {
  return {
    unavailable,
    canViewTeam,
    rep,
    courses: TRAINING_COURSES.map((course) => ({
      courseId: course.id,
      courseVersion: course.version,
      viewedModules: {},
      reviewModules: [],
      attemptsCount: 0,
      passesCount: 0,
      bestScorePercent: null,
      latestAttempt: null,
      attempts: [],
      activeQuiz: null,
    })),
  };
}

export const getTrainingOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ orgId: crmUuid() }).parse(input))
  .handler(async ({ data, context }): Promise<TrainingOverviewResponse> => {
    const { supabase, userId, email } = context;
    const access = await requireOrgMembership(supabase, userId, data.orgId);
    const canViewTeam = access.role === "admin" || access.permissions.includes("team.view");
    const rep = await resolveRepIdentity(userId, email);
    const admin = getSupabaseAdmin();

    const [progressResult, attemptsResult] = await Promise.all([
      admin
        .from("training_progress")
        .select("course_id, course_version, viewed_modules, review_modules")
        .eq("org_id", data.orgId)
        .eq("user_id", userId),
      admin
        .from("training_attempts")
        .select(
          "id, course_id, course_version, status, rep_name, rep_email, started_at, submitted_at, duration_seconds, assigned_questions, attempt_number, pass_count_to_date, score_correct, score_total, score_percent, pass_percent, passed, module_results, questions",
        )
        .eq("org_id", data.orgId)
        .eq("user_id", userId)
        .order("started_at", { ascending: false }),
    ]);

    if (
      isTrainingTableMissing(progressResult.error) ||
      isTrainingTableMissing(attemptsResult.error)
    ) {
      return emptyOverview(rep, canViewTeam, true);
    }
    if (progressResult.error) throw new Error("Could not load training progress.");
    if (attemptsResult.error) throw new Error("Could not load training attempts.");

    const progressRows = (progressResult.data ?? []) as Array<Record<string, unknown>>;
    const attemptRows = (attemptsResult.data ?? []) as Array<Record<string, unknown>>;

    const courses: CourseProgressState[] = TRAINING_COURSES.map((course) => {
      const progress = progressRows.find(
        (r) => r["course_id"] === course.id && r["course_version"] === course.version,
      );
      const viewedModules =
        progress && typeof progress["viewed_modules"] === "object" && progress["viewed_modules"]
          ? (progress["viewed_modules"] as Record<string, boolean>)
          : {};
      const reviewModules = Array.isArray(progress?.["review_modules"])
        ? (progress["review_modules"] as string[])
        : [];

      const courseAttempts = attemptRows.filter((r) => r["course_id"] === course.id);
      const submitted = courseAttempts
        .filter((r) => r["status"] === "submitted")
        .map(mapTrainingAttemptRow);
      const inProgress = courseAttempts.find(
        (r) => r["status"] === "in_progress" && r["course_version"] === course.version,
      );

      let activeQuiz: ActiveQuizSession | null = null;
      if (inProgress) {
        const assigned = Array.isArray(inProgress["assigned_questions"])
          ? (inProgress["assigned_questions"] as AssignedQuizItem[])
          : [];
        if (assigned.length > 0) {
          activeQuiz = {
            attemptId: String(inProgress["id"]),
            startedAt: String(inProgress["started_at"]),
            questions: toClientQuestions(course.id, assigned),
          };
        }
      }

      const passesCount = submitted.filter((a) => a.passed).length;
      const bestScorePercent =
        submitted.length > 0 ? Math.max(...submitted.map((a) => a.scorePercent)) : null;

      return {
        courseId: course.id,
        courseVersion: course.version,
        viewedModules,
        reviewModules,
        attemptsCount: submitted.length,
        passesCount,
        bestScorePercent,
        latestAttempt: submitted[0] ?? null,
        attempts: submitted,
        activeQuiz,
      };
    });

    return {
      unavailable: false,
      canViewTeam,
      rep,
      courses,
    };
  });

export const markTrainingModuleComplete = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        orgId: crmUuid(),
        courseId: z.string().min(1).max(120),
        moduleId: z.string().min(1).max(60),
        completed: z.boolean().default(true),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await requireOrgMembership(supabase, userId, data.orgId);

    const course = getTrainingCourse(data.courseId);
    if (!course) throw new Error("Course not found.");
    const mod = course.modules.find((m) => m.id === data.moduleId);
    if (!mod) throw new Error("Module not found.");

    const admin = getSupabaseAdmin();
    const { data: existing, error: readError } = await admin
      .from("training_progress")
      .select("id, viewed_modules, review_modules")
      .eq("org_id", data.orgId)
      .eq("user_id", userId)
      .eq("course_id", course.id)
      .eq("course_version", course.version)
      .maybeSingle();

    if (isTrainingTableMissing(readError)) {
      throw new Error(
        "Training storage isn't enabled yet. Ask an admin to run migration 0055_training.sql.",
      );
    }
    if (readError) throw new Error("Could not update module progress.");

    const viewed = {
      ...((existing?.["viewed_modules"] as Record<string, boolean> | null) ?? {}),
    };
    if (data.completed) {
      viewed[mod.id] = true;
    } else {
      delete viewed[mod.id];
    }

    const { error: upsertError } = await admin.from("training_progress").upsert(
      {
        org_id: data.orgId,
        user_id: userId,
        course_id: course.id,
        course_version: course.version,
        viewed_modules: viewed,
        review_modules: (existing?.["review_modules"] as string[] | null) ?? [],
        updated_at: new Date().toISOString(),
      },
      { onConflict: "org_id,user_id,course_id,course_version" },
    );

    if (upsertError) throw new Error("Could not save module progress.");
    return { ok: true, viewedModules: viewed };
  });

export const startTrainingQuiz = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        orgId: crmUuid(),
        courseId: z.string().min(1).max(120),
      })
      .parse(input),
  )
  .handler(async ({ data, context }): Promise<ActiveQuizSession> => {
    const { supabase, userId, email } = context;
    await requireOrgMembership(supabase, userId, data.orgId);

    const course = getTrainingCourse(data.courseId);
    if (!course) throw new Error("Course not found.");

    const admin = getSupabaseAdmin();
    const { data: progress, error: progressError } = await admin
      .from("training_progress")
      .select("viewed_modules")
      .eq("org_id", data.orgId)
      .eq("user_id", userId)
      .eq("course_id", course.id)
      .eq("course_version", course.version)
      .maybeSingle();

    if (isTrainingTableMissing(progressError)) {
      throw new Error(
        "Training storage isn't enabled yet. Ask an admin to run migration 0055_training.sql.",
      );
    }
    if (progressError) throw new Error("Could not verify module completion.");

    const viewed = (progress?.["viewed_modules"] as Record<string, boolean> | null) ?? {};
    const allViewed = course.modules.every((m) => viewed[m.id] === true);
    if (!allViewed) {
      throw new Error("Complete all course modules before starting the quiz.");
    }

    const { data: existingInProgress, error: existingError } = await admin
      .from("training_attempts")
      .select("id, started_at, assigned_questions")
      .eq("org_id", data.orgId)
      .eq("user_id", userId)
      .eq("course_id", course.id)
      .eq("course_version", course.version)
      .eq("status", "in_progress")
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (existingError && !isTrainingTableMissing(existingError)) {
      throw new Error("Could not check active quiz attempt.");
    }

    if (existingInProgress) {
      const assigned = existingInProgress["assigned_questions"] as AssignedQuizItem[];
      if (Array.isArray(assigned) && assigned.length > 0) {
        return {
          attemptId: String(existingInProgress["id"]),
          startedAt: String(existingInProgress["started_at"]),
          questions: toClientQuestions(course.id, assigned),
        };
      }
    }

    const rep = await resolveRepIdentity(userId, email);
    const assigned = drawQuizQuestions(course.id);
    const startedAt = new Date().toISOString();

    const { data: created, error: insertError } = await admin
      .from("training_attempts")
      .insert({
        org_id: data.orgId,
        user_id: userId,
        course_id: course.id,
        course_version: course.version,
        status: "in_progress",
        rep_name: rep.name,
        rep_email: rep.email,
        started_at: startedAt,
        assigned_questions: assigned,
        pass_percent: course.passPercent,
      })
      .select("id, started_at")
      .single();

    if (insertError || !created) {
      throw new Error("Could not start quiz attempt. Try again.");
    }

    return {
      attemptId: String(created["id"]),
      startedAt: String(created["started_at"]),
      questions: toClientQuestions(course.id, assigned),
    };
  });

export const submitTrainingQuiz = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    z
      .object({
        orgId: crmUuid(),
        attemptId: crmUuid(),
        answers: z.record(z.string(), z.number().int().min(0).max(3)),
      })
      .parse(input),
  )
  .handler(
    async ({
      data,
      context,
    }): Promise<{ attempt: TrainingAttemptSummary; reviewModules: string[] }> => {
      const { supabase, userId } = context;
      await requireOrgMembership(supabase, userId, data.orgId);

      const admin = getSupabaseAdmin();
      const { data: attemptRow, error: attemptError } = await admin
        .from("training_attempts")
        .select("*")
        .eq("id", data.attemptId)
        .eq("org_id", data.orgId)
        .eq("user_id", userId)
        .maybeSingle();

      if (isTrainingTableMissing(attemptError)) {
        throw new Error(
          "Training storage isn't enabled yet. Ask an admin to run migration 0055_training.sql.",
        );
      }
      if (attemptError || !attemptRow) {
        throw new Error("Quiz attempt not found.");
      }

      if (attemptRow["status"] === "submitted") {
        const mapped = mapTrainingAttemptRow(attemptRow as Record<string, unknown>);
        return {
          attempt: mapped,
          reviewModules: mapped.passed
            ? []
            : [...new Set(mapped.questions.filter((q) => !q.isCorrect).map((q) => q.moduleId))],
        };
      }

      const courseId = String(attemptRow["course_id"]);
      const courseVersion = String(attemptRow["course_version"]);
      const course = getTrainingCourse(courseId);
      if (!course) throw new Error("Course configuration missing.");

      const assigned = (attemptRow["assigned_questions"] as AssignedQuizItem[]) ?? [];
      if (!Array.isArray(assigned) || assigned.length === 0) {
        throw new Error("This quiz attempt has no assigned questions.");
      }

      const graded = gradeQuizAttempt(courseId, assigned, data.answers);

      const { data: priorRows, error: priorError } = await admin
        .from("training_attempts")
        .select("passed")
        .eq("org_id", data.orgId)
        .eq("user_id", userId)
        .eq("course_id", courseId)
        .eq("status", "submitted");

      if (priorError) throw new Error("Could not compute attempt history.");

      const priorAttempts = priorRows ?? [];
      const attemptNumber = priorAttempts.length + 1;
      const passCountToDate =
        priorAttempts.filter((r) => Boolean(r["passed"])).length + (graded.passed ? 1 : 0);

      const submittedAt = new Date().toISOString();
      const startedMs = Date.parse(String(attemptRow["started_at"]));
      const durationSeconds = Number.isFinite(startedMs)
        ? Math.max(0, Math.round((Date.parse(submittedAt) - startedMs) / 1000))
        : 0;

      const { data: updated, error: updateError } = await admin
        .from("training_attempts")
        .update({
          status: "submitted",
          submitted_at: submittedAt,
          duration_seconds: durationSeconds,
          attempt_number: attemptNumber,
          pass_count_to_date: passCountToDate,
          score_correct: graded.correct,
          score_total: graded.total,
          score_percent: graded.percent,
          pass_percent: graded.passPercent,
          passed: graded.passed,
          module_results: graded.moduleResults,
          questions: graded.questions,
        })
        .eq("id", data.attemptId)
        .eq("org_id", data.orgId)
        .eq("user_id", userId)
        .eq("status", "in_progress")
        .select("*")
        .single();

      if (updateError || !updated) {
        throw new Error("Could not save quiz results. Please try submitting again.");
      }

      // On pass: clear review flags. On fail: reset module progress so rep reviews before retaking.
      const progressUpdate = graded.passed
        ? {
            review_modules: [] as string[],
            updated_at: submittedAt,
          }
        : {
            viewed_modules: {},
            review_modules: graded.reviewModules,
            updated_at: submittedAt,
          };

      await admin.from("training_progress").upsert(
        {
          org_id: data.orgId,
          user_id: userId,
          course_id: courseId,
          course_version: courseVersion,
          ...progressUpdate,
        },
        { onConflict: "org_id,user_id,course_id,course_version" },
      );

      const mapped = mapTrainingAttemptRow(updated as Record<string, unknown>);
      return { attempt: mapped, reviewModules: graded.reviewModules };
    },
  );

export const getTeamTrainingSummary = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ orgId: crmUuid() }).parse(input))
  .handler(async ({ data, context }): Promise<TeamTrainingSummaryResponse> => {
    const { supabase, userId } = context;
    const access = await requireOrgMembership(supabase, userId, data.orgId);
    if (access.role !== "admin" && !access.permissions.includes("team.view")) {
      throw new Error("Missing required permission: team.view");
    }

    const admin = getSupabaseAdmin();
    const [membersRes, summary, config] = await Promise.all([
      admin
        .from("organization_members")
        .select("user_id, role, joined_at")
        .eq("org_id", data.orgId)
        .not("joined_at", "is", null),
      loadOrgTrainingSummaries(data.orgId),
      getOrgAccessConfig(supabase, data.orgId),
    ]);

    if (summary.unavailable) {
      return { unavailable: true, members: [], topicStats: [] };
    }
    if (membersRes.error) throw new Error("Could not load workspace members.");

    const memberRows = (membersRes.data ?? []) as Array<{
      user_id: string;
      role: string;
      joined_at: string;
    }>;
    const memberIds = memberRows.map((m) => m.user_id);

    const profilesById = new Map<
      string,
      { full_name: string | null; email: string | null; avatar_url: string | null }
    >();
    if (memberIds.length > 0) {
      const { data: profiles, error: profilesError } = await admin
        .from("profiles")
        .select("id, full_name, email, avatar_url")
        .in("id", memberIds);
      if (profilesError) throw new Error("Could not load member profiles.");
      for (const p of profiles ?? []) {
        profilesById.set(String(p["id"]), {
          full_name: (p["full_name"] as string | null) ?? null,
          email: (p["email"] as string | null) ?? null,
          avatar_url: (p["avatar_url"] as string | null) ?? null,
        });
      }
    }

    const members: TeamMemberTrainingRow[] = memberRows.map((member) => {
      const profile = profilesById.get(member.user_id);
      const roleId = config.member_roles[member.user_id] ?? member.role;
      const roleDef =
        config.custom_roles.find((r) => r.id === roleId) ??
        DEFAULT_ROLES.find((r) => r.id === member.role);
      const isDev =
        roleDef?.id === "super_admin" && isWorkspaceDev(data.orgId, member.user_id, roleId);

      const memberSummary = buildMemberTrainingSummary(
        member.user_id,
        summary.progressRows,
        summary.attemptRows,
      );

      const email = profile?.email || "";
      const name = profile?.full_name || email || "Workspace member";

      return {
        userId: member.user_id,
        name,
        email,
        avatarPath: profile?.avatar_url ?? null,
        roleName: isDev ? WORKSPACE_DEVELOPER_ROLE_NAME : (roleDef?.name ?? member.role),
        roleColor: roleDef?.color,
        courses: memberSummary.courses,
        totalAttempts: memberSummary.totalAttempts,
        totalPasses: memberSummary.totalPasses,
        recentAttempts: memberSummary.recentAttempts,
      };
    });

    members.sort((a, b) => a.name.localeCompare(b.name));

    return {
      unavailable: false,
      members,
      topicStats: summary.topicStats,
    };
  });
