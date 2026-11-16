import { expect, it } from "vitest";
import { authFlowForCallback } from "./auth-flow";

// Synthetic placeholders only; real credentials must never appear in tests.
const fragment =
  "access_token=test-access&refresh_token=test-refresh&token_type=bearer&type=recovery";

it.each(["http://localhost:8081", "https://crm.example.com"])(
  "accepts an admin recovery fragment at %s without a browser PKCE verifier",
  (origin) => {
    expect(authFlowForCallback(`${origin}/auth/reset-password#${fragment}`)).toBe("implicit");
    expect(authFlowForCallback(`${origin}/auth/reset-password/#${fragment}`)).toBe("implicit");
  },
);

it.each([
  undefined,
  "not a URL",
  "https://crm.example.com/auth",
  "https://crm.example.com/auth/reset-password",
  `https://crm.example.com/auth#${fragment}`,
  `https://crm.example.com/dashboard#${fragment}`,
  `https://crm.example.com/auth/reset-password?code=test-code#${fragment}`,
  "https://crm.example.com/auth/reset-password?code=test-code",
  `https://crm.example.com/auth/reset-password#${fragment.replace("type=recovery", "type=signup")}`,
  `https://crm.example.com/auth/reset-password#${fragment.replace("access_token=test-access", "access_token=")}`,
  `https://crm.example.com/auth/reset-password#${fragment.replace("refresh_token=test-refresh", "refresh_token=")}`,
  `https://crm.example.com/auth/reset-password#${fragment.replace("token_type=bearer", "token_type=other")}`,
])("keeps PKCE outside a complete recovery fragment: %s", (href) => {
  expect(authFlowForCallback(href)).toBe("pkce");
});
