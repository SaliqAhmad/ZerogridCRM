import type { AuthChangeEvent, Session } from "@supabase/supabase-js";

export function watchSessionChanges(
  onChange: (event: AuthChangeEvent, changedIdentity: boolean) => void,
) {
  let userId: string | undefined;
  let refreshToken: string | undefined;
  return (event: AuthChangeEvent, session: Session | null) => {
    const sameSession =
      session && userId === session.user.id && refreshToken === session.refresh_token;
    const changedIdentity = userId !== session?.user.id;
    userId = session?.user.id;
    refreshToken = session?.refresh_token;
    if (
      event === "SIGNED_OUT" ||
      event === "USER_UPDATED" ||
      (event === "SIGNED_IN" && !sameSession)
    )
      onChange(event, changedIdentity);
  };
}
