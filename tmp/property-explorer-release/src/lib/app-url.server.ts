import { parseAppUrl } from "./app-url";

export type AuthPath = "/auth" | "/auth/accept-invite" | "/auth/reset-password";

/** Never derive authentication destinations from request bodies or proxy headers. */
export function getAppUrl(path: AuthPath): string {
  const origin = parseAppUrl(process.env["APP_URL"], process.env["NODE_ENV"] === "production");
  return new URL(path, origin).href;
}
