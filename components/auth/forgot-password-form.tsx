"use client";

import { useActionState } from "react";
import Link from "next/link";
import { MailCheck } from "lucide-react";
import { requestPasswordReset, type EmailRequestState } from "@/app/auth/actions";
import { FormField } from "@/components/ui/form-field";

export function ForgotPasswordForm({ notice }: { notice?: string }) {
  const [state, formAction, pending] = useActionState<EmailRequestState, FormData>(requestPasswordReset, { email: "" });

  if (state.sent) {
    return (
      <div role="status" className="mt-8 rounded-2xl bg-[#f6f4ff] p-6 text-center">
        <MailCheck className="mx-auto text-[#6558d3]" size={28} aria-hidden />
        <h2 className="mt-3 text-lg font-bold text-slate-900">Check your email</h2>
        <p className="mt-2 text-sm leading-6 text-slate-600 [overflow-wrap:anywhere]">If {state.email} has an account, a reset link is on its way. Open it in this browser. If you ask again, only the newest link will work.</p>
        <Link href="/login" className="mt-4 inline-flex text-sm font-semibold text-[#5c4dc7] hover:underline">Back to log in</Link>
      </div>
    );
  }

  return (
    <form action={formAction} noValidate className="mt-8 space-y-5">
      {notice && !state.error && !state.fieldError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{notice}</p>}
      {state.error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{state.error}</p>}
      <FormField label="Email" error={state.fieldError}>
        {(control) => <input {...control} name="email" type="email" required autoComplete="email" defaultValue={state.email} placeholder="name@example.com" />}
      </FormField>
      <button type="submit" disabled={pending} className="flex w-full items-center justify-center rounded-xl bg-[#6558d3] px-5 py-3.5 text-sm font-semibold text-white transition hover:bg-[#5548c2] disabled:cursor-wait disabled:opacity-70">
        {pending ? "Sending…" : "Send reset link"}
      </button>
      <p className="text-center text-sm text-slate-500">Remembered it? <Link href="/login" className="font-semibold text-[#5c4dc7] hover:underline">Log in</Link></p>
    </form>
  );
}
