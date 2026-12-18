"use client";

import { useActionState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import { updatePassword, type PasswordUpdateState } from "@/app/auth/actions";
import { FormField } from "@/components/ui/form-field";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth/password";

export function ResetPasswordForm({ email }: { email: string }) {
  const [state, formAction, pending] = useActionState<PasswordUpdateState, FormData>(updatePassword, {});

  if (state.updated) {
    return (
      <div role="status" className="mt-8 rounded-2xl bg-emerald-50 p-6 text-center">
        <CheckCircle2 className="mx-auto text-emerald-600" size={28} aria-hidden />
        <h2 className="mt-3 text-lg font-bold text-slate-900">Password updated</h2>
        <p className="mt-2 text-sm leading-6 text-slate-600">Use your new password the next time you log in.</p>
        <Link href="/dashboard" className="mt-5 inline-flex items-center rounded-xl bg-[#6558d3] px-5 py-3 text-sm font-semibold text-white hover:bg-[#5548c2]">Go to dashboard <ArrowRight className="ml-2" size={16} aria-hidden /></Link>
      </div>
    );
  }

  return (
    <form action={formAction} noValidate className="mt-8 space-y-5">
      {/* Lets password managers save the new password against the right account. */}
      <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
      {state.message && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{state.message}</p>}
      {state.signedOut && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">Your reset link has expired. <Link href="/forgot-password" className="font-semibold underline">Request a new one</Link>.</p>}
      <FormField label="New password" hint={`At least ${MIN_PASSWORD_LENGTH} characters.`} error={state.errors?.password}>
        {(control) => <input {...control} name="password" type="password" required autoComplete="new-password" />}
      </FormField>
      <FormField label="Confirm new password" error={state.errors?.confirmPassword}>
        {(control) => <input {...control} name="confirmPassword" type="password" required autoComplete="new-password" />}
      </FormField>
      <button type="submit" disabled={pending} className="flex w-full items-center justify-center rounded-xl bg-[#6558d3] px-5 py-3.5 text-sm font-semibold text-white transition hover:bg-[#5548c2] disabled:cursor-wait disabled:opacity-70">
        {pending ? "Updating…" : "Update password"}
      </button>
    </form>
  );
}
