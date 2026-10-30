import { orgThemeSchema, type OrgTheme } from "./schemas";

const brandingKeys = Object.keys(orgThemeSchema.unwrap().unwrap().shape);

/** Branding settings must not replace roles, proposals or workflow records. */
export function mergeBrandingTheme(
  current: Record<string, unknown> | null,
  incoming: OrgTheme,
): Record<string, unknown> {
  const result = { ...current };
  const branding = incoming as Record<string, unknown> | null | undefined;
  for (const key of brandingKeys) {
    if (branding?.[key] !== undefined) result[key] = branding[key];
    else delete result[key];
  }
  return result;
}
