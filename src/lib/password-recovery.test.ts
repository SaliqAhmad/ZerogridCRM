import { beforeEach, expect, it, vi } from "vitest";
import { saveAndVerifyPassword } from "./password-recovery";

const account = { id: "restored-account", email: "account@example.com" };
const updateUser = vi.fn();
const signInWithPassword = vi.fn();
const signOut = vi.fn();
const auth = { updateUser, signInWithPassword, signOut } as unknown as Parameters<
  typeof saveAndVerifyPassword
>[0];

beforeEach(() => {
  vi.resetAllMocks();
  updateUser.mockResolvedValue({ data: { user: account }, error: null });
  signInWithPassword.mockResolvedValue({ data: { user: account, session: {} }, error: null });
  signOut.mockResolvedValue({ error: null });
});

it("verifies the exact new password against the recovered account, then signs out locally", async () => {
  const password = " test-password-with-spaces ";
  await saveAndVerifyPassword(auth, password);
  expect(updateUser).toHaveBeenCalledWith({ password });
  expect(signInWithPassword).toHaveBeenCalledWith({ email: account.email, password });
  expect(signOut).toHaveBeenCalledWith({ scope: "local" });
  expect(updateUser.mock.invocationCallOrder[0]!).toBeLessThan(
    signInWithPassword.mock.invocationCallOrder[0]!,
  );
  expect(signInWithPassword.mock.invocationCallOrder[0]!).toBeLessThan(
    signOut.mock.invocationCallOrder[0]!,
  );
});

it("does not treat a failed password update as success", async () => {
  updateUser.mockResolvedValue({ data: { user: null }, error: new Error("Password rejected") });
  await expect(saveAndVerifyPassword(auth, "test-password")).rejects.toThrow("Password rejected");
  expect(signInWithPassword).not.toHaveBeenCalled();
  expect(signOut).not.toHaveBeenCalled();
});

it("does not guess an email when the update response lacks an account", async () => {
  updateUser.mockResolvedValue({ data: { user: null }, error: null });
  await expect(saveAndVerifyPassword(auth, "test-password")).rejects.toThrow(
    "could not be verified",
  );
  expect(signInWithPassword).not.toHaveBeenCalled();
});

it("distinguishes recovery access from failed password authentication without exposing the password", async () => {
  signInWithPassword.mockResolvedValue({
    data: { user: null, session: null },
    error: { code: "invalid_credentials", message: "Provider detail" },
  });
  await expect(saveAndVerifyPassword(auth, "private-test-password")).rejects.toThrow(
    "fresh sign-in failed (invalid_credentials)",
  );
  expect(signOut).not.toHaveBeenCalled();
});

it.each([
  { user: { ...account, id: "other-account" }, session: {} },
  { user: account, session: null },
])("rejects an unexpected verification session", async (data) => {
  signInWithPassword.mockResolvedValue({ data, error: null });
  await expect(saveAndVerifyPassword(auth, "test-password")).rejects.toThrow(
    "unexpected account or no session",
  );
  expect(signOut).toHaveBeenCalledWith({ scope: "local" });
});

it("does not claim sign-out succeeded if it failed", async () => {
  signOut.mockResolvedValue({ error: new Error("Network error") });
  await expect(saveAndVerifyPassword(auth, "test-password")).rejects.toThrow("sign-out failed");
});
