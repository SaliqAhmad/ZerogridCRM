import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useState, useRef } from "react";
import { useServerFn } from "@tanstack/react-start";
import type { z } from "zod";
import { ManualInvitePage } from "@/components/app/manual-invite";

import { supabase } from "@/integrations/supabase/client";
import { setPasswordSchema } from "@/lib/schemas";
import { completeInviteAcceptance } from "@/lib/team.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CheckCircle2, ShieldCheck, AlertTriangle, Eye, EyeOff } from "lucide-react";

export const Route = createFileRoute("/auth/accept-invite")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Set your password — ZeroGrid CRM" },
      { name: "description", content: "Finish setting up your ZeroGrid CRM account." },
      { property: "og:title", content: "Set your password — ZeroGrid CRM" },
      { property: "og:description", content: "Finish setting up your ZeroGrid CRM account." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  component: InvitationPage,
});

function InvitationPage() {
  const [manualToken, setManualToken] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    const hash = new URLSearchParams(window.location.hash.slice(1));
    setManualToken(hash.has("invite") ? (hash.get("invite") ?? "") : null);
  }, []);
  if (manualToken === undefined) return <p className="p-8">Checking invitation…</p>;
  return manualToken !== null ? <ManualInvitePage token={manualToken} /> : <AcceptInvitePage />;
}

type FormValues = z.infer<typeof setPasswordSchema>;

function AcceptInvitePage() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const processedRef = useRef(false);

  const completeAcceptance = useServerFn(completeInviteAcceptance);

  const form = useForm<FormValues>({
    resolver: zodResolver(setPasswordSchema),
    defaultValues: { password: "", confirm: "" },
  });

  useEffect(() => {
    if (processedRef.current) return;
    processedRef.current = true;

    async function initAuth() {
      try {
        // 1. Check if Supabase passed an error in the hash fragment or query
        const hashStr = typeof window !== "undefined" ? window.location.hash.substring(1) : "";
        const searchStr = typeof window !== "undefined" ? window.location.search.substring(1) : "";

        const hashParams = new URLSearchParams(hashStr);
        const searchParams = new URLSearchParams(searchStr);

        const errorDesc =
          hashParams.get("error_description") || searchParams.get("error_description");
        if (errorDesc) {
          setLinkError(decodeURIComponent(errorDesc.replace(/\+/g, " ")));
          setLoading(false);
          setReady(false);
          return;
        }

        // 2. Check for Implicit Flow hash tokens (#access_token=...&refresh_token=...)
        const accessToken = hashParams.get("access_token");
        const refreshToken = hashParams.get("refresh_token");

        if (accessToken && refreshToken) {
          const { data, error } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });

          if (error) {
            setLinkError(error.message);
            setLoading(false);
            setReady(false);
            return;
          }

          if (data?.session) {
            if (typeof window !== "undefined" && window.history.replaceState) {
              window.history.replaceState(null, "", window.location.pathname);
            }
            setUserEmail(data.session.user.email ?? null);
            setReady(true);
            setLoading(false);
            return;
          }
        }

        // 3. Check for PKCE flow (?code=...)
        const code = searchParams.get("code");
        if (code) {
          const { data, error } = await supabase.auth.exchangeCodeForSession(code);
          if (error) {
            setLinkError(error.message);
            setLoading(false);
            setReady(false);
            return;
          }
          if (data?.session) {
            if (typeof window !== "undefined" && window.history.replaceState) {
              window.history.replaceState(null, "", window.location.pathname);
            }
            setUserEmail(data.session.user.email ?? null);
            setReady(true);
            setLoading(false);
            return;
          }
        }

        // 4. Check for OTP / token_hash (?token_hash=...&type=invite)
        const tokenHash = searchParams.get("token_hash");
        const type = searchParams.get("type") || "invite";
        if (tokenHash) {
          if (type !== "invite" && type !== "recovery")
            throw new Error("Unsupported invitation link type");
          const { data, error } = await supabase.auth.verifyOtp({
            token_hash: tokenHash,
            type,
          });
          if (error) {
            setLinkError(error.message);
            setLoading(false);
            setReady(false);
            return;
          }
          if (data?.session) {
            if (typeof window !== "undefined" && window.history.replaceState) {
              window.history.replaceState(null, "", window.location.pathname);
            }
            setUserEmail(data.session.user.email ?? null);
            setReady(true);
            setLoading(false);
            return;
          }
        }

        // 5. Check if an active session already exists in client storage
        const { data: sessionData } = await supabase.auth.getSession();
        if (sessionData?.session) {
          setUserEmail(sessionData.session.user.email ?? null);
          setReady(true);
          setLoading(false);
          return;
        }

        // No valid token or session detected
        setLoading(false);
        setReady(false);
      } catch (err: unknown) {
        const e = err as Error;
        setLinkError(e.message || "Failed to process invitation link");
        setLoading(false);
        setReady(false);
      }
    }

    initAuth();

    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) {
        setReady(true);
        setUserEmail(session.user.email ?? null);
        setLoading(false);
      }
    });

    return () => sub.subscription.unsubscribe();
  }, []);

  async function onSubmit(values: FormValues) {
    setServerError(null);
    try {
      // 1. Update user password
      const { error } = await supabase.auth.updateUser({ password: values.password });
      if (error) {
        setServerError(error.message);
        return;
      }

      // 2. Mark membership joined_at on server
      await completeAcceptance({ data: {} });

      setIsSuccess(true);
      setTimeout(() => {
        navigate({ to: "/dashboard", replace: true });
      }, 1200);
    } catch (err: unknown) {
      const e = err as Error;
      setServerError(e.message || "Failed to finalize account setup");
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center justify-center text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-md mb-3">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground font-display">
            ZeroGrid<span className="text-emerald-500">CRM</span>
          </h1>
          <p className="text-xs text-muted-foreground mt-1">Enterprise Clean Energy Workspace</p>
        </div>

        <Card className="border-border shadow-lg">
          <CardHeader>
            <CardTitle className="text-xl">
              {loading
                ? "Verifying Invitation..."
                : isSuccess
                  ? "Welcome to ZeroGrid!"
                  : !ready
                    ? "Invitation Link"
                    : "Accept Team Invitation"}
            </CardTitle>
            <CardDescription>
              {loading
                ? "Please wait while we verify your invitation link."
                : isSuccess
                  ? "Your account is activated. Redirecting to your workspace..."
                  : !ready
                    ? "We couldn't activate your session from this link."
                    : userEmail
                      ? `Set a secure password for ${userEmail} to activate your access.`
                      : "Choose a secure password to activate your CRM account."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="flex flex-col items-center justify-center py-8 text-center space-y-3">
                <LoadingSpinner className="h-8 w-8 text-primary" />
                <p className="text-sm font-medium text-foreground">
                  Verifying invitation credentials...
                </p>
                <p className="text-xs text-muted-foreground">
                  Please wait a moment while we set up your access.
                </p>
              </div>
            ) : isSuccess ? (
              <div className="flex flex-col items-center justify-center py-6 text-center space-y-3">
                <CheckCircle2 className="h-12 w-12 text-emerald-500 animate-bounce" />
                <p className="text-sm font-medium text-foreground">
                  Account activated successfully
                </p>
                <p className="text-xs text-muted-foreground">Redirecting to your workspace...</p>
              </div>
            ) : !ready ? (
              <div className="space-y-4 text-center py-4">
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-amber-500/10 text-amber-500">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-foreground">
                    {linkError ? "Invitation Issue" : "Invitation Invalid or Expired"}
                  </p>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {linkError ||
                      "This invitation link is invalid, expired, or has already been used."}
                  </p>
                </div>
                <p className="text-xs text-muted-foreground">
                  Please ask your organization administrator to resend your invite link, or sign in
                  if you have already set up your account.
                </p>
                <div className="pt-2 flex flex-col gap-2">
                  <Button asChild variant="outline" className="w-full">
                    <Link to="/auth">Go to Sign In</Link>
                  </Button>
                </div>
              </div>
            ) : (
              <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4" noValidate>
                <div className="space-y-2">
                  <Label htmlFor="password">New password</Label>
                  <div className="relative">
                    <Input
                      id="password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      placeholder="••••••••"
                      className="pr-10"
                      {...form.register("password")}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-1"
                      tabIndex={-1}
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  {form.formState.errors.password ? (
                    <p className="text-sm text-destructive">
                      {form.formState.errors.password.message}
                    </p>
                  ) : null}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="confirm">Confirm password</Label>
                  <div className="relative">
                    <Input
                      id="confirm"
                      type={showConfirm ? "text" : "password"}
                      autoComplete="new-password"
                      placeholder="••••••••"
                      className="pr-10"
                      {...form.register("confirm")}
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirm((prev) => !prev)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-1"
                      tabIndex={-1}
                    >
                      {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  {form.formState.errors.confirm ? (
                    <p className="text-sm text-destructive">
                      {form.formState.errors.confirm.message}
                    </p>
                  ) : null}
                </div>
                {serverError ? (
                  <p className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
                    {serverError}
                  </p>
                ) : null}
                <Button
                  type="submit"
                  className="w-full bg-primary text-primary-foreground hover:bg-primary/90 font-medium"
                  disabled={form.formState.isSubmitting}
                >
                  {form.formState.isSubmitting ? (
                    <span className="flex items-center gap-2">
                      <LoadingSpinner className="h-4 w-4" />
                      Activating account...
                    </span>
                  ) : (
                    "Activate & Join Team"
                  )}
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
