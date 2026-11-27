import { afterEach, expect, it, vi } from "vitest";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { requireOrgMembership, type OrgContext } from "./org.server";
import { getWebsiteResources, saveWebsiteResources } from "./website-resources.functions";

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let parse = (data: unknown) => data;
    const builder = {
      middleware: () => builder,
      validator: (validator: typeof parse) => {
        parse = validator;
        return builder;
      },
      handler:
        (handler: (args: unknown) => unknown) => (input: { data: unknown; context: unknown }) =>
          handler({ ...input, data: parse(input.data) }),
    };
    return builder;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/integrations/supabase/client.server", () => ({ getSupabaseAdmin: vi.fn() }));
vi.mock("./org.server", () => ({ requireOrgMembership: vi.fn() }));

const orgId = "11111111-1111-4111-8111-111111111111";
const context = { userId: "test-user", supabase: {} };
const title = "Resources";
const introduction = "Directory";
const regular = { title: "Team guide", description: "", url: "", visibility: "internal" };
const restricted = { ...regular, title: "Admin guide", adminOnly: true };
const input = {
  orgId,
  content: { title, introduction, links: [regular] },
  status: "published",
  revision: null,
};
type LoadedResources = {
  content: { links: { title: string; websitePending: boolean }[] };
  canManage: boolean;
  hasWebsiteDraft: boolean;
  websiteError: string | null;
};
const get = getWebsiteResources as unknown as (args: unknown) => Promise<LoadedResources>;
const save = saveWebsiteResources as unknown as (args: unknown) => Promise<unknown>;

function fixture(role: string, slug = "zerogrid") {
  const org = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    single: vi.fn().mockResolvedValue({ data: { slug } }),
  };
  const catalog = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi
      .fn()
      .mockResolvedValueOnce({ data: { links: [regular, restricted], revision: orgId } }),
    insert: vi.fn().mockReturnThis(),
    update: vi.fn().mockImplementation(({ revision }) => {
      catalog.maybeSingle.mockResolvedValueOnce({ data: { revision } });
      return catalog;
    }),
  };
  const from = vi.fn((table) => (table === "organizations" ? org : catalog));
  vi.mocked(getSupabaseAdmin).mockReturnValue({ from } as unknown as ReturnType<
    typeof getSupabaseAdmin
  >);
  vi.mocked(requireOrgMembership).mockResolvedValue({ orgId, customRoleId: role } as OrgContext);
  vi.stubEnv("CRM_RESOURCES_WORKSPACE_SLUG", "zerogrid");
  vi.stubEnv("CRM_RESOURCES_WEBSITE_URL", "https://website.test");
  vi.stubEnv("CRM_RESOURCES_TOKEN", "t".repeat(32));
  const fetch = vi.fn().mockImplementation(async () =>
    Response.json({
      content: { title, introduction, links: [] },
      status: "published",
      revision: null,
    }),
  );
  vi.stubGlobal("fetch", fetch);
  return { from, fetch, catalog };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it.each([
  ["sales", "zerogrid"],
  ["manager", "zerogrid"],
  ["admin", "other-workspace"],
])("gives %s in %s read-only access and omits restricted links", async (role, slug) => {
  const { catalog } = fixture(role, slug);
  const data = await get({ data: { orgId }, context });
  expect(data.canManage).toBe(false);
  expect(data.content.links.map((link) => link.title)).toEqual(["Team guide"]);
  await expect(get({ data: { orgId, edit: true }, context })).rejects.toThrow("permission");
  await expect(save({ data: input, context })).rejects.toThrow("permission");
  expect(catalog.update).not.toHaveBeenCalled();
});

it.each(["admin", "super_admin"])(
  "lets %s save CRM-only links without sending a website request",
  async (role) => {
    const { fetch, catalog } = fixture(role);
    await save({ data: { ...input, privateRevision: orgId, workspaceOnly: true }, context });
    expect(catalog.update).toHaveBeenCalledWith(
      expect.objectContaining({ links: [expect.objectContaining(regular)] }),
    );
    expect(fetch).not.toHaveBeenCalled();
  },
);

it.each(["admin", "super_admin", "sales"])(
  "uses the right visibility and draft preview for %s",
  async (role) => {
    const { fetch } = fixture(role);
    const live = { title: "Public guide", description: "", url: "/guide" };
    const draft = { title: "New public guide", description: "", url: "/new-guide" };
    const isAdmin = role !== "sales";
    fetch.mockImplementation(async (url: URL) => {
      const edit = url.searchParams.get("view") === "editor";
      return Response.json({
        content: { title, introduction, links: edit ? [live, draft] : [live] },
        status: edit ? "draft" : "published",
        revision: null,
      });
    });

    const result = await get({ data: { orgId }, context });
    expect(
      result.content.links.map(({ title, websitePending }) => [title, websitePending]),
    ).toEqual(
      isAdmin
        ? [
            ["Team guide", false],
            ["Admin guide", false],
            ["Public guide", false],
            ["New public guide", true],
          ]
        : [
            ["Team guide", false],
            ["Public guide", false],
          ],
    );
    expect(fetch).toHaveBeenCalledTimes(isAdmin ? 2 : 1);
  },
);

it.each(["draft", "matching draft", "published"])(
  "marks only unpublished links in Manage resources (%s)",
  async (scenario) => {
    const { fetch } = fixture("admin");
    const live = { title: "Live guide", description: "", url: "/guide" };
    const changed = { ...live, title: "Updated guide" };
    const added = { title: "Quick guide", description: "", url: "/quick" };
    const unchanged = { title: "FAQ", description: "", url: "/faq" };
    fetch.mockImplementation(async (url: URL) => {
      const editor = url.searchParams.get("view") === "editor";
      return Response.json({
        content: {
          title,
          introduction,
          links: editor || scenario !== "draft" ? [changed, added, unchanged] : [live, unchanged],
        },
        status: editor && scenario !== "published" ? "draft" : "published",
        revision: null,
      });
    });

    const result = await get({ data: { orgId, edit: true }, context });
    expect(
      result.content.links.filter((link) => link.websitePending).map((link) => link.title),
    ).toEqual(scenario === "draft" ? ["Updated guide", "Quick guide"] : []);
    expect(result.hasWebsiteDraft).toBe(scenario === "draft");
  },
);

it("publishes only the public links that have a URL", async () => {
  const { fetch } = fixture("admin");
  const publicLink = { title: "New link", description: "", url: "/new", visibility: "external" };
  const pendingUrl = { ...publicLink, title: "Pending URL", url: "" };
  await save({
    data: {
      ...input,
      privateRevision: orgId,
      content: { title, introduction, links: [regular, restricted, pendingUrl, publicLink] },
    },
    context,
  });
  expect(fetch).toHaveBeenCalledTimes(1);
  const payload = JSON.parse(fetch.mock.calls[0]![1].body);
  expect(payload.status).toBe("published");
  expect(payload.content.links).toEqual([
    { title: "New link", description: "New link", url: "/new", placement: "regular" },
  ]);
});

it("uses the individual publish endpoint and preserves a remaining draft", async () => {
  const { fetch } = fixture("admin");
  const first = { id: "first", title: "First link", description: "First", url: "/first" };
  const second = { id: "second", title: "Second link", description: "Second", url: "/second" };
  const content = { title, introduction, links: [first, second] };
  fetch.mockImplementation(async () =>
    Response.json({
      content,
      publishedContent: { ...content, links: [first] },
      revision: "new-revision",
      status: "draft",
    }),
  );
  const target = { previous: first, linkId: first.id };

  const result = await save({
    data: { ...input, content, privateRevision: orgId, target },
    context,
  });

  expect(fetch).toHaveBeenCalledTimes(1);
  const request = fetch.mock.calls[0]![1];
  expect(request.method).toBe("PATCH");
  expect(JSON.parse(request.body).target).toMatchObject({ linkId: first.id });
  expect(result).toMatchObject({
    content: { links: [expect.objectContaining(first), expect.objectContaining(second)] },
    status: "draft",
    publishedLinkKeys: [expect.stringContaining("/first")],
    websiteError: null,
  });
});

it("keeps a Quick Links edit available to retry when the website confirms Regular", async () => {
  const { fetch } = fixture("admin");
  const live = {
    id: "resource",
    title: "Guide",
    description: "Guide",
    url: "/guide",
    placement: "regular",
  };
  const publishedContent = { title, introduction, links: [live] };
  fetch.mockImplementation(async () =>
    Response.json({
      content: publishedContent,
      publishedContent,
      revision: null,
      status: "published",
    }),
  );
  const edited = { ...live, placement: "quick-links" };
  const result = await save({
    data: {
      ...input,
      content: { ...publishedContent, links: [edited] },
      privateRevision: orgId,
      target: { previous: live, linkId: live.id },
    },
    context,
  });
  expect(result).toMatchObject({
    content: { links: [expect.objectContaining(edited)] },
    websiteError: expect.stringContaining("did not save the selected placement"),
  });
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("keeps CRM resources readable during a website outage and protects the editor", async () => {
  const { fetch } = fixture("sales");
  fetch.mockImplementation(async () => Response.json({}, { status: 503 }));
  const result = await get({ data: { orgId }, context });
  expect(result.content.links.map((link) => link.title)).toEqual(["Team guide"]);
  expect(result.websiteError).toContain("Resources service is unavailable");

  const admin = fixture("admin");
  admin.fetch.mockImplementation(async () =>
    Response.json({ code: "RESOURCES_SCHEMA_OUTDATED" }, { status: 503 }),
  );
  await expect(get({ data: { orgId, edit: true }, context })).rejects.toThrow(
    "needs the Resources placement migration",
  );
});
