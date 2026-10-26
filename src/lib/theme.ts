import type { CSSProperties } from "react";
import type { OrgTheme } from "@/lib/schemas";

export const ZEROGRID_THEME: OrgTheme = {
  primary: "#0c2417",
  primary_foreground: "#f4f3ec",
  accent: "#c6f279",
  accent_foreground: "#0c2417",
  background: "#f4f3ec",
  foreground: "#0c2417",
  card: "#ffffff",
  card_foreground: "#0c2417",
  sidebar: "#0c2417",
  sidebar_foreground: "#f4f3ec",
  sidebar_primary: "#c6f279",
  sidebar_primary_foreground: "#0c2417",
  sidebar_accent: "#153825",
  sidebar_accent_foreground: "#f4f3ec",
  sidebar_border: "#1c442e",
  muted: "#ecebe1",
  muted_foreground: "#5a6e60",
  border: "#e2e1d7",
  font_display: "Space Grotesk",
  font_sans: "Inter",
  logo_url: "/icons/logo-cream.png",
  logo_dark_url: "/icons/logo-dark.png",
  favicon_url: "/icons/favicon.png",
  powered_by_servn: true,
};

/**
 * Returns the theme to use for an organization.
 * Falls back to default Servn (null) for standard organizations,
 * or ZEROGRID_THEME for ZeroGrid if not configured in the database.
 */
export function resolveOrgTheme(theme?: OrgTheme | null, slug?: string): OrgTheme {
  if (theme && (theme.primary || theme.sidebar || theme.background)) {
    return {
      ...ZEROGRID_THEME,
      ...theme,
    };
  }
  return ZEROGRID_THEME;
}

/**
 * Converts an OrgTheme into CSS custom properties applied to the workspace element.
 */
export function getThemeInlineStyles(
  theme: OrgTheme | null | undefined,
): CSSProperties | undefined {
  if (!theme) return undefined;

  const style: Record<string, string> = {};

  if (theme.background) style["--background"] = theme.background;
  if (theme.foreground) style["--foreground"] = theme.foreground;
  if (theme.card) style["--card"] = theme.card;
  if (theme.card_foreground) style["--card-foreground"] = theme.card_foreground;
  if (theme.card) style["--popover"] = theme.card;
  if (theme.card_foreground) style["--popover-foreground"] = theme.card_foreground;
  if (theme.primary) {
    style["--primary"] = theme.primary;
    style["--ring"] = theme.primary;
  }
  if (theme.primary_foreground) style["--primary-foreground"] = theme.primary_foreground;
  if (theme.accent) {
    style["--accent"] = theme.accent;
    style["--brand-soft"] = theme.accent;
  }
  if (theme.accent_foreground) style["--accent-foreground"] = theme.accent_foreground;
  if (theme.muted) {
    style["--muted"] = theme.muted;
    style["--secondary"] = theme.muted;
  }
  if (theme.muted_foreground) {
    style["--muted-foreground"] = theme.muted_foreground;
    style["--secondary-foreground"] = theme.foreground ?? "#0c2417";
  }
  if (theme.border) {
    style["--border"] = theme.border;
    style["--input"] = theme.border;
  }

  // Sidebar tokens
  if (theme.sidebar) style["--sidebar"] = theme.sidebar;
  if (theme.sidebar_foreground) style["--sidebar-foreground"] = theme.sidebar_foreground;
  if (theme.sidebar_primary) style["--sidebar-primary"] = theme.sidebar_primary;
  if (theme.sidebar_primary_foreground)
    style["--sidebar-primary-foreground"] = theme.sidebar_primary_foreground;
  if (theme.sidebar_accent) style["--sidebar-accent"] = theme.sidebar_accent;
  if (theme.sidebar_accent_foreground)
    style["--sidebar-accent-foreground"] = theme.sidebar_accent_foreground;
  if (theme.sidebar_border) style["--sidebar-border"] = theme.sidebar_border;

  // Typography tokens
  if (theme.font_display) {
    style["--font-display"] = `"${theme.font_display}", sans-serif`;
  }
  if (theme.font_sans) {
    style["--font-sans"] = `"${theme.font_sans}", sans-serif`;
  }

  // Custom stage colors aligned with ZeroGrid brand
  style["--stage-new"] = "#475569";
  style["--stage-contacted"] = "#0e7490";
  style["--stage-qualified"] = "#4338ca";
  style["--stage-quoted"] = "#b45309";
  style["--stage-won"] = "#166534";
  style["--stage-lost"] = "#991b1b";
  style["--positive"] = "#166534";
  style["--positive-soft"] = "#dcfce7";

  return style as CSSProperties;
}
