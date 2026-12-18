"use client";

import { useActionState } from "react";
import { resendConfirmation, type EmailRequestState } from "@/app/auth/actions";

/** A small inline control for accounts that are waiting on their confirmation email. */
export function ResendConfirmation({ email }: { email: string }) {
  const [state, formAction, pending] = useActionState<EmailRequestState, FormData>(resendConfirmation, { email });

  return (
    <form action={formAction} className="mt-3">
      <input type="hidden" name="email" value={email} />
      <button type="submit" disabled={pending} className="text-sm font-semibold text-[#5c4dc7] underline-offset-2 hover:underline disabled:cursor-wait disabled:opacity-70">
        {pending ? "Sending…" : state.sent ? "Send it again" : "Resend confirmation email"}
      </button>
      <p role="status" className="mt-1 text-sm text-slate-600 empty:hidden">{state.message ?? ""}</p>
      {(state.error ?? state.fieldError) && <p role="alert" className="mt-1 text-sm text-red-700">{state.error ?? state.fieldError}</p>}
    </form>
  );
}
