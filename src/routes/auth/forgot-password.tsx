import { createFileRoute, Link } from "@tanstack/react-router";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRight } from "lucide-react";
import { useState } from "react";
import type { z } from "zod";
import { useServerFn } from "@tanstack/react-start";
import { getPasswordResetRedirect } from "@/lib/auth.functions";

import { supabase } from "@/integrations/supabase/client";
import { forgotPasswordSchema } from "@/lib/schemas";
import { ZeroGridLogo } from "@/components/app/logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requestPasswordRecovery } from "@/lib/password-recovery";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/auth/forgot-password")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Reset your password — ZeroGrid CRM" },
      { name: "description", content: "Get a link to reset your ZeroGrid CRM password." },
      { property: "og:title", content: "Reset your password — ZeroGrid CRM" },
      { property: "og:description", content: "Get a link to reset your ZeroGrid CRM password." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ForgotPasswordPage,
});

type FormValues = z.infer<typeof forgotPasswordSchema>;

function ForgotPasswordPage() {
  const fetchResetRedirect = useServerFn(getPasswordResetRedirect);
  const [sent, setSent] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const form = useForm<FormValues>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: "" },
  });

  async function onSubmit(values: FormValues) {
    setServerError(null);
    try {
      const redirectTo = await fetchResetRedirect();
      await requestPasswordRecovery(supabase.auth, values.email, redirectTo);
      setSent(true);
    } catch (error) {
      setServerError(
        error instanceof Error
          ? error.message
          : "Password reset is unavailable. Please try again later.",
      );
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-6">
      <div className="w-full max-w-sm space-y-8">
        <ZeroGridLogo tone="light" />
        <div className="space-y-2">
          <p className="font-mono text-xs font-semibold uppercase tracking-[0.25em] text-[#5a6e60]">
            Password recovery
          </p>
          <h1 className="font-display text-4xl font-semibold tracking-tight text-[#0c2417]">
            Reset password
          </h1>
          <p role="status" className="text-sm text-[#5a6e60]">
            {sent
              ? "If that email has an account, a reset link is on its way."
              : "Enter your email and we'll send you a reset link."}
          </p>
        </div>
        {sent ? null : (
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5" noValidate>
            <div className="space-y-2">
              <Label
                htmlFor="email"
                className="font-mono text-xs uppercase tracking-wider text-[#0c2417]"
              >
                Email
              </Label>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                placeholder="you@company.com"
                aria-invalid={!!form.formState.errors.email}
                aria-describedby={form.formState.errors.email ? "reset-email-error" : undefined}
                className="h-11 rounded-[6px] border-[#e2e1d7] bg-white px-3.5 text-base text-[#0c2417] placeholder:text-[#5a6e60] focus-visible:border-[#0c2417] focus-visible:ring-1 focus-visible:ring-[#0c2417] sm:text-sm"
                {...form.register("email")}
              />
              {form.formState.errors.email ? (
                <p id="reset-email-error" role="alert" className="text-sm text-destructive">
                  {form.formState.errors.email.message}
                </p>
              ) : null}
            </div>
            {serverError ? (
              <p
                role="alert"
                className="rounded-[6px] bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
              >
                {serverError}
              </p>
            ) : null}
            <button
              type="submit"
              disabled={form.formState.isSubmitting}
              className="group relative flex h-11 w-full items-center justify-between rounded-[6px] bg-[#c6f279] pl-5 pr-1.5 text-xs font-mono font-semibold uppercase tracking-wider text-[#0c2417] transition-all hover:bg-[#b6eb63] active:scale-[0.99] disabled:opacity-60 shadow-sm"
            >
              <span>{form.formState.isSubmitting ? "SENDING LINK…" : "SEND RESET LINK"}</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-[4px] bg-[#0c2417] text-[#c6f279] transition-transform group-hover:translate-x-0.5">
                <ArrowRight className="h-4 w-4" />
              </span>
            </button>
          </form>
        )}
        <Link
          to="/auth"
          className="inline-flex min-h-11 items-center font-mono text-xs uppercase tracking-wider text-[#5a6e60] transition-colors hover:text-[#0c2417] hover:underline"
        >
          Back to sign in
        </Link>
      </div>
    </div>
  );
}
