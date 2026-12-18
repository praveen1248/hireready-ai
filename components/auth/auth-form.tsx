"use client";

import { useActionState } from "react";
import Link from "next/link";
import { ArrowRight, MailCheck } from "lucide-react";
import { login, register, type AuthFormState } from "@/app/auth/actions";
import { GoogleButton } from "@/components/auth/google-button";
import { ResendConfirmation } from "@/components/auth/resend-confirmation";
import { FormField } from "@/components/ui/form-field";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth/password";
import type { ProtectedPath } from "@/lib/auth/routes";

const content = {
  login: {
    action: login,
    submit: "Log in",
    pending: "Logging in…",
    passwordAutoComplete: "current-password",
    switchText: "New to HireReady AI?",
    switchLabel: "Create an account",
    switchPath: "/register",
  },
  register: {
    action: register,
    submit: "Create account",
    pending: "Creating your account…",
    passwordAutoComplete: "new-password",
    switchText: "Already have an account?",
    switchLabel: "Log in",
    switchPath: "/login",
  },
} as const;

type AuthFormProps = { mode: keyof typeof content; next: ProtectedPath; notice?: string };

export function AuthForm({ mode, next, notice }: AuthFormProps) {
  const { action, submit, pending: pendingLabel, passwordAutoComplete, switchText, switchLabel, switchPath } = content[mode];
  const [state, formAction, pending] = useActionState<AuthFormState, FormData>(action, { email: "" });
  const message = state.message ?? (state.errors ? undefined : notice);

  if (state.confirmationSent) {
    return (
      <div role="status" className="mt-8 rounded-2xl bg-[#f6f4ff] p-6 text-center">
        <MailCheck className="mx-auto text-[#6558d3]" size={28} aria-hidden />
        <h2 className="mt-3 text-lg font-bold text-slate-900">Check your email</h2>
        <p className="mt-2 text-sm leading-6 text-slate-600 [overflow-wrap:anywhere]">If {state.email} can be registered, a confirmation link is on its way. Open it in this browser to finish. Already have an account? Log in instead.</p>
        <ResendConfirmation email={state.email} />
        <Link href="/login" className="mt-4 inline-flex text-sm font-semibold text-[#5c4dc7] hover:underline">Go to log in</Link>
      </div>
    );
  }

  return (
    <div className="mt-8 space-y-5">
      <GoogleButton next={next} />
      <div className="flex items-center gap-3 text-xs text-slate-500"><span className="h-px flex-1 bg-slate-200" />or use your email<span className="h-px flex-1 bg-slate-200" /></div>
      <form action={formAction} noValidate className="space-y-5">
        <input type="hidden" name="next" value={next} />
        {message && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            <p>{message}</p>
          </div>
        )}
        <FormField label="Email" error={state.errors?.email}>
          {(control) => <input {...control} name="email" type="email" required autoComplete="email" defaultValue={state.email} placeholder="name@example.com" />}
        </FormField>
        <FormField label="Password" hint={mode === "register" ? `At least ${MIN_PASSWORD_LENGTH} characters.` : undefined} error={state.errors?.password}>
          {(control) => <input {...control} name="password" type="password" required autoComplete={passwordAutoComplete} />}
        </FormField>
        {mode === "login" && <p className="-mt-2 text-right text-sm"><Link href="/forgot-password" className="font-semibold text-[#5c4dc7] hover:underline">Forgot your password?</Link></p>}
        <button type="submit" disabled={pending} className="flex w-full items-center justify-center rounded-xl bg-[#6558d3] px-5 py-3.5 text-sm font-semibold text-white transition hover:bg-[#5548c2] disabled:cursor-wait disabled:opacity-70">
          {pending ? pendingLabel : <>{submit} <ArrowRight className="ml-2" size={16} aria-hidden /></>}
        </button>
      </form>
      {/* Outside the login form: a form can't contain another form. */}
      {state.unconfirmed && <div className="rounded-xl bg-[#f6f4ff] px-4 py-3"><p className="text-sm text-slate-600 [overflow-wrap:anywhere]">Didn’t get the email for {state.email}?</p><ResendConfirmation email={state.email} /></div>}
      <p className="text-center text-sm text-slate-500">{switchText} <Link href={`${switchPath}?next=${next}`} className="font-semibold text-[#5c4dc7] hover:underline">{switchLabel}</Link></p>
    </div>
  );
}
