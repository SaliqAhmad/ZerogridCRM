import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { crmUuid } from "./validation";
import { requireOrgMembership, type OrgContext } from "./org.server";
import { parseAppUrl } from "./app-url";
import {
  isWebsiteLink,
  resourceLink,
  websiteLinkKey,
  websiteResourceLinks,
} from "./resource-links";

const org = z.object({ orgId: crmUuid() });
const status = z.enum(["draft", "published"]);
const resourceDocument = z.object({
  title: z.string(),
  introduction: z.string(),
  links: z.array(resourceLink),
});
const responseSchema = z.object({
  content: resourceDocument,
  revision: z.string().nullable(),
  status,
});
const publishResourceTarget = z.object({
  previous: z.object({ id: z.string().nullish(), title: z.string(), url: z.string() }).nullable(),
  linkId: z.string().min(1).max(128).nullable(),
});
export type PublishResourceTarget = z.infer<typeof publishResourceTarget>;

export type WebsiteResources = z.infer<typeof responseSchema>;
export type WebsiteResourceContent = WebsiteResources["content"];

async function readPrivateResources(orgId: string) {
  const { data, error } = await getSupabaseAdmin()
    .from("workspace_resources")
    .select("links, revision")
    .eq("org_id", orgId)
    .maybeSingle();
  if (error?.code === "PGRST205" || error?.code === "42P01")
    return { links: [], privateRevision: null, catalogReady: false };
  if (error) throw new Error("Could not load workspace resources. Try again.");
  return {
    links: z.array(resourceLink).parse(data?.links ?? []),
    privateRevision: data?.revision ?? null,
    catalogReady: true,
  };
}

async function savePrivateResources(
  orgId: string,
  expected: string | null,
  links: WebsiteResourceContent["links"],
  current: Awaited<ReturnType<typeof readPrivateResources>>,
) {
  const admin = getSupabaseAdmin();
  if (!current.catalogReady) {
    if (expected === null && !links.length) return null;
    throw new Error("Ask an admin to finish setting up internal resources.");
  }
  if (current.privateRevision !== expected)
    throw new Error(
      "Workspace resources have changed. Reopen the editor to see the latest version.",
    );
  if (JSON.stringify(current.links) === JSON.stringify(links)) return expected;
  const revision = crypto.randomUUID();
  const { data, error } = await (
    expected
      ? admin
          .from("workspace_resources")
          .update({ links, revision })
          .eq("org_id", orgId)
          .eq("revision", expected)
      : admin.from("workspace_resources").insert({ org_id: orgId, links, revision })
  )
    .select("revision")
    .maybeSingle();
  if (error?.code === "23505" || (!error && !data))
    throw new Error(
      "Workspace resources have changed. Reopen the editor to see the latest version.",
    );
  if (error) throw new Error("Could not save workspace resources. Try again.");
  return revision;
}

async function canManageResources(access: OrgContext) {
  if (access.customRoleId !== "admin" && access.customRoleId !== "super_admin") return false;
  const allowedWorkspace = process.env["CRM_RESOURCES_WORKSPACE_SLUG"]?.trim() || "zerogrid";
  const { data, error } = await getSupabaseAdmin()
    .from("organizations")
    .select("slug")
    .eq("id", access.orgId)
    .single();
  if (error) throw new Error("Could not verify the Resources workspace.");
  return data?.slug === allowedWorkspace;
}

async function requestResources(
  view: "published" | "editor",
  body?: Omit<WebsiteResources, "content"> & {
    content: Omit<WebsiteResourceContent, "links"> & {
      links: ReturnType<typeof websiteResourceLinks>;
    };
  },
  target?: PublishResourceTarget,
) {
  const token = process.env["CRM_RESOURCES_TOKEN"];
  const configuredOrigin = process.env["CRM_RESOURCES_WEBSITE_URL"];
  if (!token || token.length < 32 || !configuredOrigin?.trim())
    throw new Error("The website Resources connection has not been configured.");
  const origin = parseAppUrl(configuredOrigin, process.env["NODE_ENV"] === "production");
  const url = new URL("/api/crm-resources", origin);
  url.searchParams.set("view", view);
  const response = await fetch(url, {
    method: target ? "PATCH" : body ? "POST" : "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(target ? { ...body, target } : body) } : {}),
    redirect: "error",
    signal: AbortSignal.timeout(12_000),
  }).catch(() => {
    throw new Error("The website could not be reached. Try again.");
  });
  if (response.status === 401 || response.status === 403)
    throw new Error(
      "The website rejected the CRM Resources credential. Ask an admin to check the connection.",
    );
  if (response.status === 503) {
    const failure: unknown = await response.json().catch(() => null);
    if (z.object({ code: z.literal("RESOURCES_SCHEMA_OUTDATED") }).safeParse(failure).success)
      throw new Error(
        "The website database needs the Resources placement migration. Ask a website admin to apply it.",
      );
    throw new Error(
      "The website’s Resources service is unavailable. Try again or ask an admin to check the website deployment.",
    );
  }
  if (target && response.status === 405)
    throw new Error("The website needs an update before it can publish individual resources.");
  if (response.status === 409)
    throw new Error(
      "Resources changed in the CMS. Close and reopen the editor to load the latest version.",
    );
  if (response.status === 400)
    throw new Error("Check the resource fields. Use a site path or a full HTTPS link.");
  if (response.status === 422)
    throw new Error(
      "The website did not save the selected placement. Reopen Manage resources and try again.",
    );
  if (!response.ok) throw new Error("The website could not complete the Resources request.");
  const result = responseSchema
    .extend({ publishedContent: resourceDocument.optional() })
    .safeParse(await response.json().catch(() => null));
  if (!result.success) throw new Error("The website returned an invalid Resources response.");
  if (target && !result.data.publishedContent)
    throw new Error("The website did not confirm the individual resource publish.");
  if (target?.linkId) {
    const expected = body?.content.links.find((link) => link.id === target.linkId);
    const edited = result.data.content.links.find((link) => link.id === target.linkId);
    const published = result.data.publishedContent?.links.find((link) => link.id === target.linkId);
    if (
      !expected ||
      edited?.placement !== expected.placement ||
      published?.placement !== expected.placement
    )
      throw new Error(
        "The website did not save the selected placement. Reopen Manage resources and try again.",
      );
  }
  return { ...result.data, origin };
}

export const getWebsiteResources = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => org.extend({ edit: z.boolean().optional() }).parse(input))
  .handler(async ({ data, context }) => {
    const access = await requireOrgMembership(context.supabase, context.userId, data.orgId);
    const canManage = await canManageResources(access);
    if (data.edit && !canManage) throw new Error("You do not have permission to edit Resources.");
    const [primary, privateCatalog, comparison] = await Promise.all([
      requestResources(data.edit ? "editor" : "published").then(
        (website) => ({ website, websiteError: null }),
        (error: unknown) => {
          if (data.edit) throw error;
          return {
            website: null,
            websiteError:
              error instanceof Error ? error.message : "Could not load website resources.",
          };
        },
      ),
      readPrivateResources(data.orgId),
      canManage ? requestResources(data.edit ? "published" : "editor").catch(() => null) : null,
    ]);
    const { website, websiteError } = primary;
    const { privateRevision, catalogReady } = privateCatalog;
    const editor = website && (data.edit ? website : comparison);
    const draft = editor?.status === "draft" ? editor.content.links.filter(isWebsiteLink) : null;
    const currentLinks = draft ?? website?.content.links ?? [];
    const draftIds = new Set(draft?.map((link) => link.id).filter(Boolean));
    const privateLinks = privateCatalog.links.filter((link) => !link.id || !draftIds.has(link.id));
    const privateIds = new Set(privateLinks.map((link) => link.id).filter(Boolean));
    const publicLinks = currentLinks.filter((link) => !link.id || !privateIds.has(link.id));
    const published = data.edit ? comparison : website;
    const publishedLinkKeys = published?.content.links.map(websiteLinkKey) ?? null;
    const publishedKeys = publishedLinkKeys && new Set(publishedLinkKeys);
    const hasWebsiteDraft =
      data.edit === true &&
      website !== null &&
      draft !== null &&
      (!published ||
        !publishedLinkKeys ||
        draft.length !== publishedLinkKeys.length ||
        draft.some((link, index) => websiteLinkKey(link) !== publishedLinkKeys[index]) ||
        website.content.title !== published.content.title ||
        website.content.introduction !== published.content.introduction);
    return {
      origin: website?.origin ?? "",
      revision: website?.revision ?? null,
      status: website?.status ?? ("published" as const),
      content: {
        title: website?.content.title ?? "Resources",
        introduction: website?.content.introduction ?? "",
        links: [
          ...privateLinks
            .filter((link) => canManage || !link.adminOnly)
            .map((link) => ({ ...link, websitePending: false })),
          ...publicLinks.map((link) => ({
            ...link,
            websitePending:
              draft !== null && publishedKeys !== null && !publishedKeys.has(websiteLinkKey(link)),
          })),
        ],
      },
      canManage,
      privateRevision: canManage ? privateRevision : null,
      publishedLinkKeys: data.edit ? publishedLinkKeys : null,
      hasWebsiteDraft,
      websiteError,
      catalogReady,
    };
  });

export const saveWebsiteResources = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    org
      .merge(responseSchema)
      .extend({
        privateRevision: crmUuid().nullable().optional(),
        workspaceOnly: z.boolean().optional(),
        target: publishResourceTarget.optional(),
      })
      .refine((input) => !input.target || (input.status === "published" && !input.workspaceOnly))
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const access = await requireOrgMembership(context.supabase, context.userId, data.orgId);
    if (!(await canManageResources(access)))
      throw new Error("You do not have permission to edit Resources.");
    const { content, revision, status } = data;
    const current = await readPrivateResources(data.orgId);
    const privateLinks = content.links
      .filter((link) => !isWebsiteLink(link))
      .map((link) => ({
        ...link,
        id: link.id ?? crypto.randomUUID(),
      }));
    const publicLinks = websiteResourceLinks(content.links);
    if (data.workspaceOnly) {
      const privateRevision = await savePrivateResources(
        data.orgId,
        data.privateRevision ?? null,
        privateLinks,
        current,
      );
      return {
        content: { ...content, links: [...privateLinks, ...content.links.filter(isWebsiteLink)] },
        revision,
        status,
        privateRevision,
        publishedLinkKeys: null,
        websiteError: null,
      };
    }
    const publishingIds = new Set(publicLinks.map((link) => link.id).filter(Boolean));
    // An internal link stays recoverable if its first website save fails.
    const transitioning = current.links.filter((link) => link.id && publishingIds.has(link.id));
    let privateRevision = await savePrivateResources(
      data.orgId,
      data.privateRevision ?? null,
      [...privateLinks, ...transitioning],
      current,
    );
    let website: Awaited<ReturnType<typeof requestResources>>;
    try {
      website = await requestResources(
        "editor",
        { revision, status, content: { ...content, links: publicLinks } },
        data.target,
      );
    } catch (error) {
      return {
        content: { ...content, links: [...privateLinks, ...content.links.filter(isWebsiteLink)] },
        revision,
        status: "draft" as const,
        privateRevision,
        publishedLinkKeys: null,
        websiteError:
          error instanceof Error ? error.message : "Could not save the website resources.",
      };
    }
    let websiteError: string | null = null;
    if (transitioning.length) {
      try {
        privateRevision = await savePrivateResources(data.orgId, privateRevision, privateLinks, {
          ...current,
          links: [...privateLinks, ...transitioning],
          privateRevision,
        });
      } catch {
        websiteError =
          "The website was updated, but the CRM couldn’t finish moving some links. Reopen the editor and try again.";
      }
    }
    const { publishedContent, ...saved } = website;
    return {
      ...saved,
      publishedLinkKeys: publishedContent?.links.map(websiteLinkKey),
      privateRevision,
      content: { ...website.content, links: [...privateLinks, ...website.content.links] },
      websiteError,
    };
  });
