import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  inspectManualInvitation,
  registerFromInvitation,
  acceptSignedInInvitation,
} from "@/lib/manual-invitations.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export function ManualInvitePage({ token }: { token: string }) {
  const inspect = useServerFn(inspectManualInvitation);
  const register = useServerFn(registerFromInvitation);
  const accept = useServerFn(acceptSignedInInvitation);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [details, setDetails] = useState<{
    email: string;
    fullName: string;
    expiresAt: string;
  } | null>(null);
  const [sessionEmail, setSessionEmail] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"create" | "signin">("create");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [created, setCreated] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([inspect({ data: { token } }), supabase.auth.getSession()])
      .then(([invitation, session]) => {
        if (!active) return;
        setDetails(invitation);
        setSessionEmail(session.data.session?.user.email ?? null);
      })
      .catch(() => {
        if (active)
          setError(
            "This invitation cannot be verified. It may be invalid, expired, revoked or already used. Ask your administrator for a new link.",
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) setSessionEmail(session?.user.email ?? null);
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [inspect, token]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!details || busy) return;
    setError("");
    setBusy(true);
    try {
      if (!sessionEmail) {
        if (mode === "create") {
          if (password.length < 8 || password !== confirm)
            throw new Error("Use at least 8 characters and matching passwords.");
          await register({ data: { token, password } });
          setCreated(true);
          window.history.replaceState(null, "", window.location.pathname);
          setPassword("");
          setConfirm("");
          return;
        }
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: details.email,
          password,
        });
        if (signInError) throw new Error("Sign-in failed. Check your password and try again.");
      }
      await accept({ data: { token } });
      await queryClient.cancelQueries();
      queryClient.clear();
      window.history.replaceState(null, "", window.location.pathname);
      navigate({ to: "/dashboard", replace: true });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not accept invitation");
    } finally {
      setBusy(false);
    }
  }

  const wrongAccount =
    sessionEmail && details && sessionEmail.toLowerCase() !== details.email.toLowerCase();
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>Accept team invitation</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {loading ? (
            <p>Checking your invitation…</p>
          ) : created ? (
            <>
              <p>
                Your account is ready and your invitation has been accepted. Sign in with the
                password you just chose.
              </p>
              <Button asChild className="w-full">
                <Link to="/auth">Sign in</Link>
              </Button>
            </>
          ) : details ? (
            <>
              <p className="text-sm text-muted-foreground">
                Invitation for <strong>{details.email}</strong>. Expires{" "}
                {new Date(details.expiresAt).toLocaleDateString()}.
              </p>
              {wrongAccount ? (
                <div className="space-y-3">
                  <p className="text-sm">
                    You are signed in as {sessionEmail}. Switch to the invited account to continue.
                  </p>
                  <Button
                    disabled={busy}
                    onClick={async () => {
                      const { error: signOutError } = await supabase.auth.signOut();
                      if (signOutError) {
                        setError("Could not sign out. Try again.");
                        return;
                      }
                      queryClient.clear();
                      setSessionEmail(null);
                    }}
                  >
                    Switch account
                  </Button>
                </div>
              ) : (
                <form onSubmit={submit} className="space-y-4">
                  {!sessionEmail && (
                    <>
                      <div className="flex gap-2">
                        <Button
                          type="button"
                          variant={mode === "create" ? "default" : "outline"}
                          disabled={busy}
                          onClick={() => {
                            setMode("create");
                            setError("");
                          }}
                        >
                          New account
                        </Button>
                        <Button
                          type="button"
                          variant={mode === "signin" ? "default" : "outline"}
                          disabled={busy}
                          onClick={() => {
                            setMode("signin");
                            setError("");
                          }}
                        >
                          I have an account
                        </Button>
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="manual-password">
                          {mode === "create" ? "Choose a password" : "Your existing password"}
                        </Label>
                        <Input
                          id="manual-password"
                          type="password"
                          autoComplete={mode === "create" ? "new-password" : "current-password"}
                          required
                          maxLength={128}
                          minLength={mode === "create" ? 8 : 1}
                          value={password}
                          onChange={(event) => setPassword(event.target.value)}
                        />
                      </div>
                      {mode === "create" && (
                        <div className="space-y-2">
                          <Label htmlFor="manual-confirm">Confirm password</Label>
                          <Input
                            id="manual-confirm"
                            type="password"
                            autoComplete="new-password"
                            required
                            maxLength={128}
                            value={confirm}
                            onChange={(event) => setConfirm(event.target.value)}
                          />
                        </div>
                      )}
                    </>
                  )}
                  <Button className="w-full" type="submit" disabled={busy}>
                    {busy
                      ? "Please wait…"
                      : sessionEmail
                        ? "Accept invitation"
                        : mode === "create"
                          ? "Create account and join"
                          : "Sign in and join"}
                  </Button>
                </form>
              )}
            </>
          ) : (
            <div className="space-y-3">
              <p>
                This invitation is unavailable. Ask your administrator for a new link, or sign in if
                you have already joined.
              </p>
              <Button asChild variant="outline">
                <Link to="/auth">Sign in</Link>
              </Button>
            </div>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
