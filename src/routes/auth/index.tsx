import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRight } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { z } from "zod";

import { supabase } from "@/integrations/supabase/client";
import { APP_VERSION } from "@/lib/app-version";
import { signInSchema } from "@/lib/schemas";
import { ZeroGridLogo } from "@/components/app/logo";
import { useStartup } from "@/components/app/startup-context";
import { readWithDeadline } from "@/lib/read-deadline";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/auth/")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Sign in — ZeroGrid CRM" },
      {
        name: "description",
        content: "Sign in to your ZeroGrid CRM workspace.",
      },
      { property: "og:title", content: "Sign in — ZeroGrid CRM" },
      { property: "og:description", content: "Sign in to your ZeroGrid CRM workspace." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AuthPage,
});

type FormValues = z.infer<typeof signInSchema>;

function AuthPage() {
  const navigate = useNavigate();
  const { start, finish } = useStartup();
  const [serverError, setServerError] = useState<string | null>(null);

  const form = useForm<FormValues>({
    resolver: zodResolver(signInSchema),
    defaultValues: { email: "", password: "" },
  });

  const enterDashboard = useCallback(async () => {
    start();
    try {
      await navigate({ to: "/dashboard", replace: true });
    } catch {
      finish();
      setServerError("We couldn’t open your workspace. Try signing in again.");
    }
  }, [start, finish, navigate]);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("reauth") === "1") {
      setServerError("Your session expired. Please sign in again.");
      finish();
      return;
    }
    const controller = new AbortController();
    void readWithDeadline(() => supabase.auth.getSession(), controller.signal).then(
      ({ data }) => {
        if (controller.signal.aborted) return;
        if (data.session) void enterDashboard();
        else finish();
      },
      () => {
        if (!controller.signal.aborted) finish();
      },
    );
    return () => controller.abort();
  }, [enterDashboard, finish]);

  async function onSubmit(values: FormValues) {
    setServerError(null);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: values.email,
        password: values.password,
      });
      if (error) {
        setServerError("Those credentials didn't work. Check your email and password.");
        return;
      }
      await enterDashboard();
    } catch {
      setServerError("We couldn’t sign you in. Check your connection and try again.");
    }
  }

  return (
    <div className="grid min-h-screen w-full grid-cols-1 gap-4 bg-background p-3 lg:grid-cols-2">
      {/* Left — ZeroGrid brand card */}
      <div className="auth-brand-surface relative hidden flex-col items-center justify-between overflow-hidden rounded-2xl p-12 text-center lg:flex xl:p-16">
        <div aria-hidden />

        <div className="relative max-w-xl space-y-6">
          <div className="inline-flex items-center gap-2 rounded-[4px] border border-[#c6f279]/30 bg-[#c6f279]/10 px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-[#c6f279]">
            Ultra-Efficient Climate Systems
          </div>
          <h2 className="font-display text-5xl font-medium leading-[1.05] tracking-tight text-[#f4f3ec] xl:text-6xl">
            Clean air. Quiet heat.
            <span className="block text-[#c6f279]">Whole-home comfort.</span>
          </h2>
          <p className="mx-auto max-w-md text-base leading-relaxed text-[#f4f3ec]/80">
            Cold-climate inverter heat pumps, multi-zone automation, and hospital-grade air
            purification in one engineering-led platform.
          </p>
        </div>

        <p className="relative font-mono text-[11px] font-medium uppercase tracking-[0.25em] text-[#f4f3ec]/60">
          © 2026 ZeroGrid · Version {APP_VERSION}
        </p>
      </div>

      {/* Right — form */}
      <div className="flex flex-col px-6 py-8 sm:px-12 lg:px-16">
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center">
          <div className="my-auto space-y-8 py-8">
            <div className="space-y-4">
              <ZeroGridLogo tone="light" size="lg" className="mb-6 self-start" />
              <div className="space-y-2">
                <p className="font-mono text-xs font-semibold uppercase tracking-[0.25em] text-[#5a6e60]">
                  Welcome back
                </p>
                <h1 className="font-display text-4xl font-semibold tracking-tight text-[#0c2417] sm:text-5xl">
                  Sign in.
                </h1>
                <p className="text-sm text-[#5a6e60]">Enter your credentials to continue.</p>
              </div>
            </div>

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
                  placeholder="you@company.com"
                  autoComplete="email"
                  className="h-11 rounded-[6px] border-[#e2e1d7] bg-white px-3.5 text-sm text-[#0c2417] placeholder:text-[#5a6e60]/70 focus-visible:border-[#0c2417] focus-visible:ring-1 focus-visible:ring-[#0c2417]"
                  {...form.register("email")}
                />
                {form.formState.errors.email ? (
                  <p className="text-sm text-destructive">{form.formState.errors.email.message}</p>
                ) : null}
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label
                    htmlFor="password"
                    className="font-mono text-xs uppercase tracking-wider text-[#0c2417]"
                  >
                    Password
                  </Label>
                  <Link
                    to="/auth/forgot-password"
                    className="font-mono text-[11px] uppercase tracking-wider text-[#5a6e60] hover:text-[#0c2417] hover:underline transition-colors"
                  >
                    Forgot password?
                  </Link>
                </div>
                <PasswordInput
                  id="password"
                  placeholder="••••••••"
                  autoComplete="current-password"
                  className="h-11 rounded-[6px] border-[#e2e1d7] bg-white px-3.5 text-sm text-[#0c2417] placeholder:text-[#5a6e60]/70 focus-visible:border-[#0c2417] focus-visible:ring-1 focus-visible:ring-[#0c2417]"
                  {...form.register("password")}
                />
                {form.formState.errors.password ? (
                  <p className="text-sm text-destructive">
                    {form.formState.errors.password.message}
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

              {/* ZeroGrid Signature Action Button: Lime background, bold uppercase mono font, dark right arrow chip */}
              <button
                type="submit"
                disabled={form.formState.isSubmitting}
                className="group relative flex h-11 w-full items-center justify-between rounded-[6px] bg-[#c6f279] pl-5 pr-1.5 text-xs font-mono font-semibold uppercase tracking-wider text-[#0c2417] transition-all hover:bg-[#b6eb63] active:scale-[0.99] disabled:opacity-60 shadow-sm"
              >
                <span>{form.formState.isSubmitting ? "SIGNING IN…" : "SIGN IN"}</span>
                <span className="flex h-8 w-8 items-center justify-center rounded-[4px] bg-[#0c2417] text-[#c6f279] transition-transform group-hover:translate-x-0.5">
                  <ArrowRight className="h-4 w-4" />
                </span>
              </button>
            </form>

            <p className="text-center font-mono text-[11px] uppercase tracking-wider text-[#5a6e60]">
              Admin invite only. Need access? Contact your workspace owner.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
