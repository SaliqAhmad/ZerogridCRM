import { z } from "zod";

export function isResourceDestination(value: string) {
  if (/[\s\p{Cc}\\]/u.test(value)) return false;
  if (value.startsWith("/")) return !value.startsWith("//");
  if (!/^https:\/\//i.test(value)) return false;
  try {
    const url = new URL(value);
    return Boolean(url.hostname && !url.username && !url.password);
  } catch {
    return false;
  }
}

export const resourcePlacement = z.enum(["regular", "featured", "quick-links"]);

export const resourcePlacementLabels: Record<z.infer<typeof resourcePlacement>, string> = {
  regular: "Regular",
  featured: "Featured",
  "quick-links": "Quick Links",
};

export const resourceLink = z
  .object({
    id: z.string().nullish(),
    title: z.string().trim().min(1).max(90),
    description: z.string().trim().max(240),
    category: z.string().trim().max(36).nullish(),
    placement: resourcePlacement.nullish(),
    url: z
      .string()
      .trim()
      .refine((url) => !url || isResourceDestination(url)),
    visibility: z.enum(["internal", "external"]).default("external"),
    adminOnly: z.boolean().default(false),
  })
  .transform((link) => {
    const visibility = link.adminOnly ? "internal" : link.visibility;
    const legacyPlacement = (visibility === "internal" || !link.url) && !link.placement;
    if (legacyPlacement && link.category === "Featured") {
      return { ...link, visibility, category: null, placement: "featured" as const };
    }
    if (legacyPlacement && link.category === "Quick Links") {
      return { ...link, visibility, category: null, placement: "quick-links" as const };
    }
    return {
      ...link,
      visibility,
      placement: link.placement ?? "regular",
    };
  });

export type ResourceLink = z.infer<typeof resourceLink>;

export function quickLinkInitial(title: string) {
  const first = title.normalize("NFD").replace(/\p{M}/gu, "").trim().charAt(0).toUpperCase();
  return /^[A-Z]$/.test(first) ? first : "#";
}

const quickLinkTitleOrder = new Intl.Collator("en", { sensitivity: "base", numeric: true });

/** Sort only CRM quick-link display positions, without changing saved/public website order. */
export function alphabetizeDirectoryQuickLinks<T extends Pick<ResourceLink, "placement" | "title">>(
  links: readonly T[],
): T[] {
  const quickLinks = links
    .filter((link) => link.placement === "quick-links")
    .sort((a, b) => quickLinkTitleOrder.compare(a.title, b.title));
  let index = 0;
  return links.map((link) => (link.placement === "quick-links" ? quickLinks[index++]! : link));
}

export function resourceCategoryOptions(links: ResourceLink[]) {
  const categories = new Map(
    ["General", "Tools", "Guides", "Incentives"].map((label) => [label.toLowerCase(), label]),
  );
  for (const { category } of links) {
    const label = category?.trim();
    if (!label) continue;
    const value = label.toLowerCase();
    if (!categories.has(value)) categories.set(value, label);
  }
  return categories;
}

export const resourceAudienceLabels = {
  admins: "Admins and super-admins only",
  members: "All CRM members",
  public: "CRM and public website",
};

export function resourceAudience(link: ResourceLink): keyof typeof resourceAudienceLabels {
  if (link.adminOnly) return "admins";
  return link.visibility === "external" ? "public" : "members";
}

export const isWebsiteLink = ({ visibility, adminOnly, url }: ResourceLink) =>
  visibility === "external" && !adminOnly && isResourceDestination(url);

export function websiteLinkKey({ title, description, category, placement, url }: ResourceLink) {
  return JSON.stringify([title, description || title, category || "", placement, url]);
}

export function websiteResourceLinks(links: ResourceLink[]) {
  return links
    .filter(isWebsiteLink)
    .map(({ id, title, description, category, placement, url }) => ({
      id,
      title,
      description: description || title,
      category,
      placement,
      url,
    }));
}
