import { expect, it, vi } from "vitest";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { updateMyProfile } from "./profile.functions";

vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/integrations/supabase/client.server", () => ({ getSupabaseAdmin: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let validate: (data: FormData) => FormData;
    const chain = {
      middleware: () => chain,
      validator: (fn: typeof validate) => {
        validate = fn;
        return chain;
      },
      handler:
        (fn: (request: { data: FormData; context: unknown }) => unknown) =>
        (request: { data: FormData; context: unknown }) =>
          fn({ ...request, data: validate(request.data) }),
    };
    return chain;
  },
}));

const userId = "00000000-0000-4000-8000-000000000001";
const oldPath = userId + "/00000000-0000-4000-8000-000000000002.png";

function mockProfile() {
  const upload = vi.fn().mockResolvedValue({ error: null });
  const remove = vi.fn().mockResolvedValue({ error: null });
  vi.mocked(getSupabaseAdmin).mockReturnValue({
    storage: { from: vi.fn().mockReturnValue({ upload, remove }) },
  } as unknown as ReturnType<typeof getSupabaseAdmin>);
  const lookupId = vi.fn().mockReturnValue({
    single: vi
      .fn()
      .mockResolvedValue({ data: { full_name: "Old name", avatar_url: oldPath }, error: null }),
  });
  const comparePath = vi.fn();
  const updateId = vi.fn().mockReturnValue({ eq: comparePath });
  const update = vi.fn().mockImplementation((patch) => {
    comparePath.mockReturnValue({
      select: () => ({
        maybeSingle: async () => ({ data: patch, error: null }),
      }),
    });
    return { eq: updateId };
  });
  const supabase = { from: vi.fn().mockReturnValue({ select: () => ({ eq: lookupId }), update }) };
  const call = updateMyProfile as unknown as (request: {
    data: FormData;
    context: { userId: string; supabase: typeof supabase };
  }) => Promise<{ fullName: string; avatarPath: string | null }>;
  return {
    upload,
    remove,
    update,
    updateId,
    lookupId,
    comparePath,
    submit: (data: FormData) => call({ data, context: { userId, supabase } }),
  };
}

it("uses the authenticated profile ID for both the update and photo storage", async () => {
  const profile = mockProfile();
  const data = new FormData();
  data.set("name", "  New name  ");
  data.set("avatarAction", "replace");
  data.set("userId", "00000000-0000-4000-8000-000000000003");
  data.set(
    "avatar",
    new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], "photo.png", {
      type: "image/png",
    }),
  );

  const saved = await profile.submit(data);
  expect(saved.fullName).toBe("New name");
  expect(saved.avatarPath).toMatch(new RegExp("^" + userId + "/"));
  expect(profile.lookupId).toHaveBeenCalledWith("id", userId);
  expect(profile.updateId).toHaveBeenCalledWith("id", userId);
  expect(profile.comparePath).toHaveBeenCalledWith("avatar_url", oldPath);
  expect(profile.remove).toHaveBeenCalledWith([oldPath]);
});

it("rejects a file disguised as a PNG without uploading or editing the profile", async () => {
  const profile = mockProfile();
  const data = new FormData();
  data.set("name", "New name");
  data.set("avatarAction", "replace");
  data.set("avatar", new File(["<svg></svg>"], "photo.png", { type: "image/png" }));

  await expect(profile.submit(data)).rejects.toThrow("Choose a valid JPG, PNG, or WebP image.");
  expect(profile.upload).not.toHaveBeenCalled();
  expect(profile.update).not.toHaveBeenCalled();
});
