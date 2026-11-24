import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { crmUuid } from "./validation";
import { requireOrgMembership, type OrgContext } from "./org.server";
import { parseAppUrl } from "./app-url";

const org = z.object({ orgId: crmUuid() });
const status = z.enum(["draft", "published"]);
const resourceDocument = z.object({
  title: z.string(),
  introduction: z.string(),
  links: z.array(
    z.object({
      id: z.string().nullish(),
      title: z.string(),
      description: z.string(),
      category: z.string().nullish(),
      url: z.string(),
    }),
  ),
});
const responseSchema = z.object({
  content: resourceDocument,
  revision: z.string().nullable(),
  status,
});

export type WebsiteResources = z.infer<typeof responseSchema>;
export type WebsiteResourceContent = WebsiteResources["content"];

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

async function requestResources(view: "published" | "editor", body?: WebsiteResources) {
  const token = process.env["CRM_RESOURCES_TOKEN"];
  const configuredOrigin = process.env["CRM_RESOURCES_WEBSITE_URL"];
  if (!token || token.length < 32 || !configuredOrigin?.trim())
    throw new Error("The website Resources connection has not been configured.");
  const origin = parseAppUrl(configuredOrigin, process.env["NODE_ENV"] === "production");
  const url = new URL("/api/crm-resources", origin);
  url.searchParams.set("view", view);
  const response = await fetch(url, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    redirect: "error",
    signal: AbortSignal.timeout(12_000),
  }).catch(() => {
    throw new Error("The website could not be reached. Try again.");
  });
  if (response.status === 409)
    throw new Error(
      "Resources changed in the CMS. Close and reopen the editor to load the latest version.",
    );
  if (response.status === 400)
    throw new Error("Check the resource fields. Use a site path or a full HTTPS link.");
  if (!response.ok) throw new Error("The website could not complete the Resources request.");
  const result = responseSchema.safeParse(await response.json().catch(() => null));
  if (!result.success) throw new Error("The website returned an invalid Resources response.");
  return { ...result.data, origin };
}

export const getWebsiteResources = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => org.extend({ edit: z.boolean().optional() }).parse(input))
  .handler(async ({ data, context }) => {
    const access = await requireOrgMembership(context.supabase, context.userId, data.orgId);
    const canManage = await canManageResources(access);
    if (data.edit && !canManage) throw new Error("You do not have permission to edit Resources.");
    return { ...(await requestResources(data.edit ? "editor" : "published")), canManage };
  });

export const saveWebsiteResources = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => org.merge(responseSchema).parse(input))
  .handler(async ({ data, context }) => {
    const access = await requireOrgMembership(context.supabase, context.userId, data.orgId);
    if (!(await canManageResources(access)))
      throw new Error("You do not have permission to edit Resources.");
    const { content, revision, status } = data;
    return requestResources("editor", { content, revision, status });
  });
