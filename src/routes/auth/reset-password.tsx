import { createFileRoute, Link } from "@tanstack/react-router";
import { InlineLoading } from "@/components/ui/loading-spinner";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRight } from "lucide-react";
import { useEffect, useState } from "react";
import type { z } from "zod";

import { supabase } from "@/integrations/supabase/client";
import { setPasswordSchema } from "@/lib/schemas";
import { saveAndVerifyPassword } from "@/lib/password-recovery";
import { ZeroGridLogo } from "@/components/app/logo";
import { Button } from "@/components/ui/button";
import { PasswordInput } from "@/components/ui/password-input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/auth/reset-password")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Choose a new password — ZeroGrid CRM" },
      { name: "description", content: "Set a new password for your ZeroGrid CRM account." },
      { property: "og:title", content: "Choose a new password — ZeroGrid CRM" },
      { property: "og:description", content: "Set a new password for your ZeroGrid CRM account." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ResetPasswordPage,
});

type FormValues = z.infer<typeof setPasswordSchema>;

function ResetPasswordPage() {
  const [state, setState] = useState<"checking" | "ready" | "invalid" | "saved">("checking");
  const [serverError, setServerError] = useState<string | null>(null);
  const form = useForm<FormValues>({
    resolver: zodResolver(setPasswordSchema),
    defaultValues: { password: "", confirm: "" },
  });

  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY" || session) {
        setState((current) => (current === "saved" ? current : "ready"));
      }
    });
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) setState((current) => (current === "saved" ? current : "ready"));
      else setTimeout(() => setState((s) => (s === "checking" ? "invalid" : s)), 1500);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  async function onSubmit(values: FormValues) {
    setServerError(null);
    try {
      await saveAndVerifyPassword(supabase.auth, values.password);
      form.reset();
      setState("saved");
    } catch (error) {
      setServerError(
        error instanceof Error ? error.message : "Password recovery failed. Please try again.",
      );
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-6">
      <div className="w-full max-w-sm space-y-8">
        <ZeroGridLogo tone="light" />
        <div className="space-y-2">
          <p className="font-mono text-xs font-semibold uppercase tracking-[0.25em] text-[#5a6e60]">
            Security
          </p>
          <h1 className="font-display text-4xl font-semibold tracking-tight text-[#0c2417]">
            {state === "saved" ? "Password updated" : "New password"}
          </h1>
        </div>
        {state === "saved" ? (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground" role="status">
              Your new password was saved and verified with a fresh sign-in. You are now signed out.
              Sign in again using your new password.
            </p>
            <Button asChild>
              <Link to="/auth">Sign in</Link>
            </Button>
          </div>
        ) : state === "checking" ? (
          <InlineLoading message="Checking your link…" />
        ) : state === "invalid" ? (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              This reset link is invalid or has expired.
            </p>
            <Button asChild variant="outline">
              <Link to="/auth/forgot-password">Send a new link</Link>
            </Button>
          </div>
        ) : (
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5" noValidate>
            <div className="space-y-2">
              <Label
                htmlFor="password"
                className="font-mono text-xs uppercase tracking-wider text-[#0c2417]"
              >
                New password
              </Label>
              <PasswordInput
                id="password"
                placeholder="••••••••"
                autoComplete="new-password"
                className="h-11 rounded-[6px] border-[#e2e1d7] bg-white px-3.5 text-sm text-[#0c2417] placeholder:text-[#5a6e60]/70 focus-visible:border-[#0c2417] focus-visible:ring-1 focus-visible:ring-[#0c2417]"
                {...form.register("password")}
              />
              {form.formState.errors.password ? (
                <p className="text-sm text-destructive">{form.formState.errors.password.message}</p>
              ) : null}
            </div>
            <div className="space-y-2">
              <Label
                htmlFor="confirm"
                className="font-mono text-xs uppercase tracking-wider text-[#0c2417]"
              >
                Confirm password
              </Label>
              <PasswordInput
                id="confirm"
                confirmation
                placeholder="••••••••"
                autoComplete="new-password"
                className="h-11 rounded-[6px] border-[#e2e1d7] bg-white px-3.5 text-sm text-[#0c2417] placeholder:text-[#5a6e60]/70 focus-visible:border-[#0c2417] focus-visible:ring-1 focus-visible:ring-[#0c2417]"
                {...form.register("confirm")}
              />
              {form.formState.errors.confirm ? (
                <p className="text-sm text-destructive">{form.formState.errors.confirm.message}</p>
              ) : null}
            </div>
            {serverError ? (
              <p className="rounded-[6px] bg-destructive/10 px-3 py-2.5 text-sm text-destructive">
                {serverError}
              </p>
            ) : null}
            <button
              type="submit"
              disabled={form.formState.isSubmitting}
              className="group relative flex h-11 w-full items-center justify-between rounded-[6px] bg-[#c6f279] pl-5 pr-1.5 text-xs font-mono font-semibold uppercase tracking-wider text-[#0c2417] transition-all hover:bg-[#b6eb63] active:scale-[0.99] disabled:opacity-60 shadow-sm"
            >
              <span>{form.formState.isSubmitting ? "SAVING PASSWORD…" : "SAVE PASSWORD"}</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-[4px] bg-[#0c2417] text-[#c6f279] transition-transform group-hover:translate-x-0.5">
                <ArrowRight className="h-4 w-4" />
              </span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
