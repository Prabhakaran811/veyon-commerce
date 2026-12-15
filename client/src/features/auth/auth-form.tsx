"use client";

import Link from "next/link";
import { Eye, EyeOff } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { env } from "@/config/env";
import { ApiRequestError, postApiData } from "@/services/api";
import { safeNext, sessionSchema } from "./session";
import { useAuthOptions } from "./use-session";

type Mode = "login" | "register" | "forgot" | "reset" | "verify";
type Fields = {
  fullName: string; email: string; phone: string; password: string;
  confirmPassword: string; rememberMe: boolean; acceptTerms: boolean;
};
type TextField = Exclude<keyof Fields, "rememberMe" | "acceptTerms">;

const label = {
  login: "Sign in", register: "Create account", forgot: "Send reset link",
  reset: "Reset password", verify: "Verify email",
} satisfies Record<Mode, string>;
const email = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address").max(254));
const password = z.string().min(12, "Use at least 12 characters").max(128);
const confirmation = { password, confirmPassword: z.string().max(128) };
const passwordsMatch = (data: { password: string; confirmPassword: string }) => data.password === data.confirmPassword;
const mismatch = { path: ["confirmPassword"], message: "Passwords must match" };
const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/, "Open the link from your email");
const forms = {
  login: z.object({ email: z.union([email, z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9_.-]{2,39}$/)], {
    error: "Enter a valid email address or Super Admin username",
  }), password: z.string().min(1, "Enter your password").max(128), rememberMe: z.boolean() }),
  register: z.object({
    fullName: z.string().trim().min(2, "Enter your full name").max(120),
    email,
    phone: z.union([z.literal(""), z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/, "Enter a valid mobile number")
      .refine((value) => { const digits = value.replace(/\D/g, "").length; return digits >= 7 && digits <= 15; }, "Enter a valid mobile number")]),
    ...confirmation,
    acceptTerms: z.literal(true, { error: "Accept the terms and privacy policy" }),
  }).refine(passwordsMatch, mismatch),
  forgot: z.object({ email }),
  resend: z.object({ email }),
  reset: z.object({ ...confirmation, token }).refine(passwordsMatch, mismatch),
  verify: z.object({ token }),
};
const accepted = z.object({ accepted: z.literal(true) });
const inputStyle = "w-full rounded-md border border-input bg-background px-3 py-2.5 text-sm focus-visible:outline-2 focus-visible:outline-ring";
const googleMessages: Record<string, string> = {
  unavailable: "Google sign-in is currently unavailable.",
  invalid: "The Google sign-in request expired. Start again.",
  cancelled: "Google sign-in was cancelled.",
  failed: "Google sign-in could not be completed. Try again.",
  "link-required": "An account already uses this email. Sign in with your password, then link Google from My Account.",
};

function GoogleButton({ next }: { next: string }) {
  const options = useAuthOptions();
  const url = env.apiUrl + "/auth/google?" + new URLSearchParams({ next });
  return (
    <div className="space-y-3">
      <button
        type="button"
        disabled={!options.data?.google}
        onClick={() => window.location.assign(url)}
        className="google-button flex min-h-11 w-full items-center justify-center gap-2.5 rounded-[4px] border border-[#747775] bg-white px-3 text-sm font-medium text-[#1f1f1f] enabled:hover:bg-[#f8faff] disabled:opacity-60"
      >
        <span aria-hidden="true" className="google-mark size-[18px] shrink-0" /> Continue with Google
      </button>
      {!options.isPending && !options.data?.google && <p className="text-sm text-muted-foreground">Google sign-in is currently unavailable.</p>}
    </div>
  );
}

export function AuthForm({ mode, next, google }: { mode: Mode; next?: string; google?: string }) {
  const destination = safeNext(next);
  const [resend, setResend] = useState(false);
  const [reveal, setReveal] = useState(false);
  const [result, setResult] = useState<{ message: string; error: boolean } | undefined>();
  const [canResend, setCanResend] = useState(false);
  const active = resend ? "resend" : mode;
  const { register, handleSubmit, clearErrors, setError, formState: { errors, isSubmitting } } = useForm<Fields>({
    defaultValues: { fullName: "", email: "", phone: "", password: "", confirmPassword: "", rememberMe: false, acceptTerms: false },
  });

  async function submit(values: Fields) {
    setResult(undefined);
    clearErrors();
    const rawToken = new URLSearchParams(window.location.hash.slice(1)).get("token");
    const validated = forms[active].safeParse({ ...values, token: rawToken });
    if (!validated.success) {
      for (const issue of validated.error.issues) {
        const field = issue.path[0];
        if (field === "token") setResult({ error: true, message: issue.message });
        else setError(field as keyof Fields, { message: issue.message });
      }
      return;
    }
    const payload = validated.data;
    try {
      if (active === "login") {
        const { data } = await postApiData("/auth/login", payload, sessionSchema);
        window.location.assign(next ? destination : data.role === "ADMIN" || data.role === "SUPER_ADMIN" ? "/admin/dashboard" : destination);
        return;
      }
      if (active === "register" || active === "forgot" || active === "resend") {
        const path = { register: "/register", forgot: "/forgot-password", resend: "/resend-verification" }[active];
        await postApiData("/auth" + path, payload, accepted);
        setResult({ error: false, message: active === "forgot"
          ? "If the email is eligible, a password reset link will be sent."
          : "If the email is eligible, a verification link will be sent. Check your inbox and spam folder." });
        if (active === "register") setCanResend(true);
        return;
      }
      if (active === "verify") {
        await postApiData("/auth/verify-email", payload, z.object({ verified: z.literal(true) }));
        setResult({ error: false, message: "Email verified. You can now sign in." });
      } else {
        await postApiData("/auth/reset-password", payload, z.object({ reset: z.literal(true) }));
        setResult({ error: false, message: "Password reset. Sign in with your new password." });
      }
      window.history.replaceState(null, "", window.location.pathname);
    } catch (error) {
      if (error instanceof ApiRequestError && error.code === "EMAIL_UNVERIFIED") setCanResend(true);
      setResult({ error: true, message: error instanceof ApiRequestError ? error.message : "The request failed. Try again." });
    }
  }

  function field(name: TextField, text: string, options: { type?: string; autoComplete?: string; maxLength?: number } = {}, trailing?: ReactNode) {
    return (
      <div className="space-y-1.5">
        <label htmlFor={name} className="block text-sm font-medium">{text}</label>
        <div className="relative">
          <input {...register(name)} {...options} id={name} className={inputStyle + (trailing ? " pr-12" : "")}
            aria-invalid={Boolean(errors[name])} aria-describedby={errors[name] ? name + "-error" : undefined} />
          {trailing}
        </div>
        {errors[name] && <p id={name + "-error"} className="text-sm text-destructive">{errors[name]?.message}</p>}
      </div>
    );
  }

  const showsEmail = ["login", "register", "forgot", "resend"].includes(active);
  const showsPassword = ["login", "register", "reset"].includes(active);
  return (
    <section className="space-y-6 rounded-xl border border-border bg-background p-6 shadow-sm sm:p-9">
      <h1 className="text-3xl font-bold tracking-tight">{resend ? "Resend verification" : label[mode]}</h1>
      {!resend && (mode === "login" || mode === "register") && <GoogleButton next={destination} />}
      {google && googleMessages[google] && <p role="alert" className="rounded-md bg-muted p-3 text-sm">{googleMessages[google]}</p>}
      <form className="space-y-4" onSubmit={handleSubmit(submit)} noValidate>
        {active === "register" && field("fullName", "Full name", { autoComplete: "name", maxLength: 120 })}
        {showsEmail && field("email", active === "login" ? "Email address or Super Admin username" : "Email address", {
          type: active === "login" ? "text" : "email", autoComplete: active === "login" ? "username" : "email", maxLength: 254,
        })}
        {active === "register" && field("phone", "Mobile number (optional)", { type: "tel", autoComplete: "tel", maxLength: 20 })}
        {showsPassword && field("password", "Password", {
          type: reveal ? "text" : "password", autoComplete: active === "login" ? "current-password" : "new-password", maxLength: 128,
        }, <button type="button" aria-label={reveal ? "Hide password" : "Show password"} onClick={() => setReveal(!reveal)}
          className="absolute inset-y-0 right-0 grid w-11 place-items-center text-muted-foreground">
          {reveal ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>)}
        {(active === "register" || active === "reset") && field("confirmPassword", "Confirm password", {
          type: "password", autoComplete: "new-password", maxLength: 128,
        })}
        {active === "login" && <div className="flex flex-wrap justify-between gap-2 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" {...register("rememberMe")} /> Remember me</label>
          <Link href="/forgot-password" className="text-primary underline underline-offset-4">Forgot password?</Link>
        </div>}
        {active === "register" && <div className="space-y-1.5">
          <div className="flex items-start gap-2 text-sm">
            <input id="acceptTerms" className="mt-1" type="checkbox" {...register("acceptTerms")} aria-describedby={errors.acceptTerms ? "terms-error" : undefined} />
            <div><label htmlFor="acceptTerms">I accept the </label><Link href="/terms" target="_blank" className="text-primary underline">terms</Link> and <Link href="/privacy" target="_blank" className="text-primary underline">privacy policy</Link>.</div>
          </div>
          {errors.acceptTerms && <p className="text-sm text-destructive" id="terms-error">{errors.acceptTerms.message}</p>}
        </div>}
        {result && <p role={result.error ? "alert" : "status"} className={result.error ? "text-sm text-destructive" : "text-sm text-primary"}>{result.message}</p>}
        <Button type="submit" className="w-full disabled:opacity-60" disabled={isSubmitting}>
          {isSubmitting ? "Please wait…" : resend ? "Send verification link" : label[mode]}
        </Button>
      </form>
      <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm text-primary">
        {mode === "login" && !resend && <Link className="underline underline-offset-4" href="/register">Create an account</Link>}
        {(mode !== "login" || resend) && <Link className="underline underline-offset-4" href="/login">Return to sign in</Link>}
        {(canResend || mode === "verify") && !resend && <button type="button" onClick={() => { setResend(true); setResult(undefined); clearErrors(); }}
          className="underline underline-offset-4">Resend verification</button>}
      </div>
    </section>
  );
}
