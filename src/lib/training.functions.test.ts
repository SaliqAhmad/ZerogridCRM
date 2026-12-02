import { beforeEach, describe, expect, it, vi } from "vitest";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { requireOrgMembership } from "@/lib/org.server";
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
      validator: (fn: typeof validate) => {
        validate = fn;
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
});
