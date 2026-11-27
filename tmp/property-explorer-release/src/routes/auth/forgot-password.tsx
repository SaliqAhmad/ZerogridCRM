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
import { ServnLogo } from "@/components/app/logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/auth/forgot-password")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Reset your password — Servn CRM" },
      { name: "description", content: "Get a link to reset your Servn password." },
      { property: "og:title", content: "Reset your password — Servn CRM" },
      { property: "og:description", content: "Get a link to reset your Servn password." },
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
      const { error } = await supabase.auth.resetPasswordForEmail(values.email, { redirectTo });
      // Same message whether or not the account exists.
      if (error && /rate|too many/i.test(error.message)) {
        setServerError("Too many requests. Wait a minute and try again.");
        return;
      }
      setSent(true);
    } catch {
      setServerError("Password reset is unavailable. Please try again later.");
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-6">
      <div className="w-full max-w-sm space-y-8">
        <ServnLogo tone="light" />
        <div className="space-y-2">
          <p className="font-mono text-xs font-semibold uppercase tracking-[0.25em] text-[#5a6e60]">
            Password recovery
          </p>
          <h1 className="font-display text-4xl font-semibold tracking-tight text-[#0c2417]">
            Reset password
          </h1>
          <p className="text-sm text-[#5a6e60]">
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
                className="h-11 rounded-[6px] border-[#e2e1d7] bg-white px-3.5 text-sm text-[#0c2417] placeholder:text-[#5a6e60]/70 focus-visible:border-[#0c2417] focus-visible:ring-1 focus-visible:ring-[#0c2417]"
                {...form.register("email")}
              />
              {form.formState.errors.email ? (
                <p className="text-sm text-destructive">{form.formState.errors.email.message}</p>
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
              <span>{form.formState.isSubmitting ? "SENDING LINK…" : "SEND RESET LINK"}</span>
              <span className="flex h-8 w-8 items-center justify-center rounded-[4px] bg-[#0c2417] text-[#c6f279] transition-transform group-hover:translate-x-0.5">
                <ArrowRight className="h-4 w-4" />
              </span>
            </button>
          </form>
        )}
        <Link
          to="/auth"
          className="block font-mono text-[11px] uppercase tracking-wider text-[#5a6e60] hover:text-[#0c2417] hover:underline transition-colors"
        >
          Back to sign in
        </Link>
      </div>
    </div>
  );
}
