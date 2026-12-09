import { beforeEach, describe, expect, it, vi } from "vitest";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { requireOrgMembership } from "@/lib/org.server";
import { getOrgAccessConfig } from "@/lib/roles.server";
import { TRAINING_COURSES } from "./training-courses";
import {
  getTeamTrainingSummary,
  getTrainingOverview,
  startTrainingQuiz,
} from "./training.functions";

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let validate = (value: unknown) => value;
    const chain = {
      middleware: () => chain,
      validator: (validator: typeof validate | { parse: typeof validate }) => {
        validate = typeof validator === "function" ? validator : (value) => validator.parse(value);
        return chain;
      },
      handler: (fn: (input: unknown) => unknown) => (args: { data: unknown; context: unknown }) =>
        fn({ ...args, data: validate(args.data) }),
    };
    return chain;
  },
}));

vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/integrations/supabase/client.server", () => ({ getSupabaseAdmin: vi.fn() }));
vi.mock("@/lib/org.server", () => ({ requireOrgMembership: vi.fn() }));
vi.mock("@/lib/roles.server", () => ({ getOrgAccessConfig: vi.fn() }));
vi.mock("@/lib/super-admin.server", () => ({ isWorkspaceDev: vi.fn() }));

const orgId = "11111111-1111-4111-8111-111111111111";
const userId = "22222222-2222-4222-8222-222222222222";
const context = { userId, email: "rep@zerogridhomes.com", supabase: {} };

type Handler = (args: { data: unknown; context: unknown }) => Promise<unknown>;

function makeAdminMock(tables: Record<string, unknown>) {
  return {
    from: (table: string) => {
      const handler = tables[table];
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: () => chain,
        not: () => chain,
        in: () => chain,
        order: () => chain,
        limit: () => chain,
        maybeSingle: async () => handler,
        single: async () => handler,
        then: (resolve: (val: unknown) => void) => Promise.resolve(handler).then(resolve),
      };
      return chain;
    },
  };
}

describe("training server functions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(requireOrgMembership).mockResolvedValue({
      orgId,
      role: "sales",
      customRoleId: "sales",
      roleDef: {
        id: "sales",
        name: "Sales",
        description: "",
        isSystem: true,
        baseRole: "sales",
        permissions: ["leads.view"],
      },
      permissions: ["leads.view"],
      userId,
    });
  });

  it("degrades gracefully when training migration tables do not exist yet", async () => {
    vi.mocked(getSupabaseAdmin).mockReturnValue(
      makeAdminMock({
        profiles: { data: { full_name: "Jane Rep", email: "rep@zerogridhomes.com" }, error: null },
        training_progress: { data: null, error: { code: "PGRST205", message: "schema cache" } },
        training_attempts: { data: null, error: { code: "PGRST205", message: "schema cache" } },
      }) as unknown as ReturnType<typeof getSupabaseAdmin>,
    );

    const res = (await (getTrainingOverview as unknown as Handler)({
      data: { orgId },
      context,
    })) as { unavailable: boolean; canViewTeam: boolean; courses: unknown[] };

    expect(res.unavailable).toBe(true);
    expect(res.canViewTeam).toBe(false);
    expect(res.courses).toHaveLength(2);
  });

  it("blocks starting the quiz until all modules are completed", async () => {
    vi.mocked(getSupabaseAdmin).mockReturnValue(
      makeAdminMock({
        training_progress: { data: { viewed_modules: { m1: true } }, error: null },
      }) as unknown as ReturnType<typeof getSupabaseAdmin>,
    );

    await expect(
      (startTrainingQuiz as unknown as Handler)({
        data: { orgId, courseId: "masssave-2026-residential-rebates" },
        context,
      }),
    ).rejects.toThrow(/Complete all course modules/);
  });

  it("denies team training summary to reps without team.view", async () => {
    await expect(
      (getTeamTrainingSummary as unknown as Handler)({
        data: { orgId },
        context,
      }),
    ).rejects.toThrow(/Missing required permission: team\.view/);
  });

  it("summarizes each member's attempts in one pass and retains historical course scores", async () => {
    const otherId = "33333333-3333-4333-8333-333333333333";
    const course = TRAINING_COURSES[0]!;
    const readAttemptOwner = vi.fn((id: string) => id);
    const attempt = (id: string, owner: string, score: number, submittedAt: string) => ({
      id,
      get user_id() {
        return readAttemptOwner(owner);
      },
      course_id: course.id,
      course_version: "previous",
      passed: score >= 80,
      score_percent: score,
      submitted_at: submittedAt,
    });
    vi.mocked(requireOrgMembership).mockResolvedValueOnce({
      role: "admin",
    } as Awaited<ReturnType<typeof requireOrgMembership>>);
    vi.mocked(getOrgAccessConfig).mockResolvedValue({ custom_roles: [], member_roles: {} });
    vi.mocked(getSupabaseAdmin).mockReturnValue(
      makeAdminMock({
        organization_members: {
          data: [
            { user_id: userId, role: "sales" },
            { user_id: otherId, role: "sales" },
          ],
        },
        profiles: { data: [] },
        training_progress: {
          data: [
            {
              user_id: userId,
              course_id: course.id,
              course_version: course.version,
              viewed_modules: { [course.modules[0]!.id]: true },
            },
          ],
        },
        training_attempts: {
          data: [
            attempt("latest", userId, 60, "2026-12-03"),
            attempt("other", otherId, 100, "2026-12-02"),
            attempt("passed", userId, 90, "2026-12-01"),
          ],
        },
      }) as unknown as ReturnType<typeof getSupabaseAdmin>,
    );

    const run = getTeamTrainingSummary as unknown as (
      args: Parameters<Handler>[0],
    ) => ReturnType<typeof getTeamTrainingSummary>;
    const result = await run({ data: { orgId }, context });
    const summary = result.members.find((member) => member.userId === userId);
    expect(summary?.courses[course.id]).toMatchObject({
      modulesCompleted: 1,
      attemptsCount: 2,
      passesCount: 1,
      bestScorePercent: 90,
      latestScorePercent: 60,
    });
    expect(summary?.recentAttempts.map(({ id }) => id)).toEqual(["latest", "passed"]);
    expect(result.members.find((member) => member.userId === otherId)?.totalAttempts).toBe(1);
    expect(readAttemptOwner).toHaveBeenCalledTimes(3);
  });
});
