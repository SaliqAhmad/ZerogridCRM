import { expect, it } from "vitest";
import { userErrorMessage } from "./user-error";

it("preserves actionable CRM messages and translates common backend errors", () => {
  const fallback = "We couldn’t save the lead. Try again.";
  expect(userErrorMessage(new Error("Choose an active member."), fallback)).toBe(
    "Choose an active member.",
  );
  expect(userErrorMessage(new Error("Failed to fetch"), fallback)).toMatch(/Check your connection/);
  expect(userErrorMessage({ message: "permission denied for table leads" }, fallback)).toMatch(
    /workspace permissions/,
  );
  expect(userErrorMessage(new Error("JWT expired"), fallback)).toMatch(/Sign in again/);
  expect(userErrorMessage(new Error('relation "public.leads" does not exist'), fallback)).toBe(
    fallback,
  );
  expect(userErrorMessage(new Error('[{"code":"invalid_type"}]'), fallback)).toBe(fallback);
});
