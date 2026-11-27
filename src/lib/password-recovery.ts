import type { SupabaseClient } from "@supabase/supabase-js";

type RecoveryAuth = Pick<SupabaseClient["auth"], "updateUser" | "signInWithPassword" | "signOut">;

export async function requestPasswordRecovery(
  auth: Pick<SupabaseClient["auth"], "resetPasswordForEmail">,
  email: string,
  redirectTo: string,
): Promise<void> {
  const { error } = await auth.resetPasswordForEmail(email, { redirectTo });
  if (!error) return;
  if (error.status === 429 || /rate|too many/i.test(error.message)) {
    throw new Error("Too many requests. Wait a minute and try again.");
  }
  throw new Error(
    "We could not request a password reset. Try again later or contact your administrator.",
  );
}

/** Recovery access alone does not prove the account can sign in with a password. */
export async function saveAndVerifyPassword(auth: RecoveryAuth, password: string): Promise<void> {
  const updated = await auth.updateUser({ password });
  if (updated.error) throw updated.error;
  const user = updated.data.user;
  if (!user?.id || !user.email) {
    throw new Error(
      "The password update could not be verified. Open a new recovery link and try again.",
    );
  }

  // Use the account returned by Auth, never a typed email or profile field.
  // The password stays in memory and is sent only to the existing Auth client.
  const verified = await auth.signInWithPassword({ email: user.email, password });
  if (verified.error) {
    const code = verified.error.code;
    const detail = code && /^[a-z_]+$/.test(code) ? ` (${code})` : "";
    throw new Error(
      `The password update was accepted, but a fresh sign-in failed${detail}. Please try again; your recovery access alone does not verify password sign-in.`,
    );
  }
  if (!verified.data.session || verified.data.user?.id !== user.id) {
    await auth.signOut({ scope: "local" });
    throw new Error(
      "The sign-in verification returned an unexpected account or no session. Please try a new recovery link.",
    );
  }

  const signedOut = await auth.signOut({ scope: "local" });
  if (signedOut.error) {
    throw new Error(
      "Your password was saved and sign-in verified, but sign-out failed. Please sign out before testing again.",
    );
  }
}
