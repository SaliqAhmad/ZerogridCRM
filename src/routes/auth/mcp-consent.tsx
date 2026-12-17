import { createFileRoute } from "@tanstack/react-router";
import { CheckCircle2, ShieldCheck, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { ZeroGridLogo } from "@/components/app/logo";
import { LoadingState } from "@/components/ui/loading-spinner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/auth/mcp-consent")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Authorize Claude Connector — ZeroGrid CRM" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: McpConsentPage,
});

function isSafeRedirect(uri: string): boolean {
  try {
    const parsed = new URL(uri);
    if (parsed.protocol === "https:") return true;
    return (
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    );
  } catch {
    return false;
  }
}

function McpConsentPage() {
  const [params] = useState(() => {
    if (typeof window === "undefined") {
      return {
        clientId: "",
        redirectUri: "",
        state: "",
        codeChallenge: "",
        codeChallengeMethod: "",
      };
    }
    const sp = new URLSearchParams(window.location.search);
    return {
      clientId: sp.get("client_id") ?? "",
      redirectUri: sp.get("redirect_uri") ?? "",
      state: sp.get("state") ?? "",
      codeChallenge: sp.get("code_challenge") ?? "",
      codeChallengeMethod: sp.get("code_challenge_method") ?? "",
    };
  });

  const [sessionEmail, setSessionEmail] = useState<string | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState<string | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const validRequest =
    Boolean(params.clientId) &&
    isSafeRedirect(params.redirectUri) &&
    params.codeChallenge.length >= 43 &&
    params.codeChallengeMethod === "S256";

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      if (data.session) {
        setSessionEmail(data.session.user.email ?? "Signed-in user");
        setAccessToken(data.session.access_token);
        setRefreshToken(data.session.refresh_token);
      }
      setCheckingSession(false);
    });
    return () => {
      active = false;
    };
  }, []);

  async function handleSignIn(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    const { data, error: signInError } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    setSubmitting(false);
    if (signInError || !data.session) {
      setError("Invalid email or password. Please check your ZeroGrid CRM credentials.");
      return;
    }
    setSessionEmail(data.session.user.email ?? email.trim());
    setAccessToken(data.session.access_token);
    setRefreshToken(data.session.refresh_token);
  }

  async function handleApprove() {
    if (!accessToken || !refreshToken) return;
    setError(null);
    setSubmitting(true);
    try {
      const response = await fetch("/api/oauth/authorize", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          access_token: accessToken,
          refresh_token: refreshToken,
          client_id: params.clientId,
          redirect_uri: params.redirectUri,
          code_challenge: params.codeChallenge,
          code_challenge_method: "S256",
          state: params.state || undefined,
        }),
      });
      const payload = (await response.json()) as {
        redirect_to?: string;
        error_description?: string;
      };
      if (!response.ok || !payload.redirect_to) {
        setError(payload.error_description ?? "Could not authorize connection.");
        setSubmitting(false);
        return;
      }
      window.location.assign(payload.redirect_to);
    } catch {
      setError("Network error while authorizing. Please try again.");
      setSubmitting(false);
    }
  }

  function handleDeny() {
    if (!isSafeRedirect(params.redirectUri)) return;
    const url = new URL(params.redirectUri);
    url.searchParams.set("error", "access_denied");
    if (params.state) url.searchParams.set("state", params.state);
    window.location.assign(url.toString());
  }

  async function handleSwitchAccount() {
    await supabase.auth.signOut();
    setSessionEmail(null);
    setAccessToken(null);
    setRefreshToken(null);
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <div className="w-full max-w-md space-y-6 rounded-2xl border border-border bg-card p-6 shadow-sm">
        <div className="flex items-center justify-between">
          <ZeroGridLogo />
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
            <ShieldCheck className="h-3.5 w-3.5" />
            OAuth 2.1 PKCE
          </span>
        </div>

        <div className="space-y-1.5">
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            Connect Claude to ZeroGrid CRM
          </h1>
          <p className="text-sm text-muted-foreground">
            Actions will run using your own CRM account and workspace permissions.
          </p>
        </div>

        {!validRequest ? (
          <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
            Invalid or incomplete OAuth authorization request. Open this page from Claude&apos;s
            Custom Connector settings.
          </div>
        ) : checkingSession ? (
          <LoadingState size="sm" message="Checking your CRM session…" />
        ) : !sessionEmail ? (
          <form onSubmit={handleSignIn} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="mcp-email">CRM Email</Label>
              <Input
                id="mcp-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="mcp-password">Password</Label>
              <PasswordInput
                id="mcp-password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            {error && (
              <p className="text-sm text-destructive" role="alert">
                {error}
              </p>
            )}
            <Button type="submit" className="w-full" disabled={submitting}>
              {submitting ? "Signing in..." : "Sign in to ZeroGrid CRM"}
            </Button>
          </form>
        ) : (
          <div className="space-y-5">
            <div className="rounded-lg border border-border bg-muted/40 p-3.5 text-sm">
              <div className="text-xs text-muted-foreground">Signed in as</div>
              <div className="mt-0.5 font-medium text-foreground">{sessionEmail}</div>
            </div>

            <div className="space-y-2 text-sm">
              <div className="font-medium text-foreground">Requested permissions:</div>
              <ul className="space-y-1.5 text-muted-foreground">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  View your workspaces and search contacts / leads
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  List, add, update, and complete tasks
                </li>
                <li className="flex items-center gap-2">
                  <XCircle className="h-4 w-4 shrink-0 text-muted-foreground" />
                  Delete actions are disabled
                </li>
              </ul>
            </div>

            {error && (
              <p className="text-sm text-destructive" role="alert">
                {error}
              </p>
            )}

            <div className="flex gap-2.5">
              <Button
                type="button"
                variant="outline"
                className="flex-1"
                onClick={handleDeny}
                disabled={submitting}
              >
                Cancel
              </Button>
              <Button
                type="button"
                className="flex-1"
                onClick={handleApprove}
                disabled={submitting}
              >
                {submitting ? "Authorizing..." : "Authorize Claude"}
              </Button>
            </div>

            <button
              type="button"
              onClick={handleSwitchAccount}
              className="w-full text-center text-xs text-muted-foreground underline hover:text-foreground"
            >
              Use a different CRM account
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
