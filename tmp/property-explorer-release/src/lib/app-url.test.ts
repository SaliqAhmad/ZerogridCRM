import { afterEach, describe, expect, it, vi } from "vitest";
import { parseAppUrl } from "./app-url";
import { getAppUrl } from "./app-url.server";

afterEach(() => vi.unstubAllEnvs());

describe("canonical application URLs", () => {
  it.each(["http://localhost:8080", "http://127.0.0.1:8080", "http://[::1]:8080"])(
    "supports explicit local development: %s",
    (origin) => {
      expect(parseAppUrl(origin, false)).toBe(origin);
    },
  );

  it.each(["https://temporary.example", "https://staging.example", "https://crm.example"])(
    "builds callbacks from environment configuration: %s",
    (origin) => {
      vi.stubEnv("APP_URL", `${origin}/`);
      vi.stubEnv("NODE_ENV", "production");
      expect(getAppUrl("/auth/accept-invite")).toBe(`${origin}/auth/accept-invite`);
      expect(getAppUrl("/auth/reset-password")).toBe(`${origin}/auth/reset-password`);
      expect(getAppUrl("/auth")).toBe(`${origin}/auth`);
    },
  );

  it.each([
    undefined,
    "",
    "not-a-url",
    "//crm.example",
    "https://crm.example/app",
    "https://crm.example?next=evil",
    "https://crm.example/#token",
    "https://user:password@crm.example",
    "javascript:alert(1)",
    "http://crm.example",
    "http://127.attacker.example",
    "ftp://crm.example",
  ])("rejects missing or unsafe configuration without echoing its value", (value) => {
    expect(() => parseAppUrl(value, false)).toThrow(/APP_URL/);
  });

  it.each(["http://localhost:8080", "https://localhost", "https://127.0.0.1", "http://[::1]:8080"])(
    "rejects loopback in deployed production mode: %s",
    (value) => {
      expect(() => parseAppUrl(value, true)).toThrow(/APP_URL/);
    },
  );

  it("fails closed instead of deriving an origin from hosting or request values", () => {
    vi.stubEnv("APP_URL", "");
    vi.stubEnv("VERCEL_URL", "untrusted.example");
    expect(() => getAppUrl("/auth/accept-invite")).toThrow(/APP_URL/);
  });
});
