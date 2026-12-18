"use client";

import { useLayoutEffect, useRef, useState, useTransition, type SubmitEvent } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import { saveProfile } from "@/app/onboarding/actions";
import { FormField } from "@/components/ui/form-field";
import { useLocalProfileDraft } from "@/hooks/use-local-profile-draft";
import { EMPTY_PROFILE, MAX_FIELD_LENGTH, normalizeProfile, validateProfile, type ProfileErrors } from "@/lib/profile";
import { CAREER_STAGES, type CandidateProfile } from "@/types";

const focusOnMount = (element: HTMLElement | null) => element?.focus();

export function ProfileForm({ savedProfile }: { savedProfile: CandidateProfile | null }) {
  const localDraft = useLocalProfileDraft();
  // Only unsaved edits live in state; everything else comes from the saved profile.
  const [edits, setEdits] = useState<Partial<CandidateProfile>>({});
  const [errors, setErrors] = useState<ProfileErrors>({});
  const [status, setStatus] = useState<"editing" | "saved" | "failed" | "signed-out">("editing");
  const [pending, startTransition] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);

  const canUseLocalDraft = !savedProfile && localDraft !== null && Object.keys(edits).length === 0;
  const values: CandidateProfile = { ...EMPTY_PROFILE, ...savedProfile, ...edits };

  // Next.js keeps this page mounted while hidden, so clear the old result on leaving.
  useLayoutEffect(() => () => setStatus("editing"), []);

  function updateField<K extends keyof CandidateProfile>(field: K, value: CandidateProfile[K]) {
    setEdits((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  }

  function showErrors(nextErrors: ProfileErrors) {
    setErrors(nextErrors);
    setStatus("editing");
    const firstInvalid = (["fullName", "targetRole", "experienceLevel", "country"] as const).find((field) => nextErrors[field]);
    formRef.current?.querySelector<HTMLElement>(`[name="${firstInvalid}"]`)?.focus();
  }

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const profile = normalizeProfile(values);
    const nextErrors = validateProfile(profile);
    if (Object.keys(nextErrors).length > 0) {
      showErrors(nextErrors);
      return;
    }

    setStatus("editing");
    startTransition(async () => {
      try {
        const result = await saveProfile(profile);
        startTransition(() => {
          if (result.status === "invalid") {
            showErrors(result.errors);
            return;
          }
          if (result.status === "saved") setEdits({});
          setStatus(result.status);
        });
      } catch {
        // The request never completed, for example because the network dropped.
        startTransition(() => setStatus("failed"));
      }
    });
  }

  if (status === "saved") {
    return (
      <div className="py-12 text-center">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 text-emerald-600"><CheckCircle2 size={28} aria-hidden /></span>
        <h1 ref={focusOnMount} tabIndex={-1} className="mt-5 text-2xl font-bold text-slate-900 outline-none">Profile saved</h1>
        <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-500">Your details are saved to your account. You can come back and change them at any time.</p>
        <div className="mt-7 flex flex-wrap justify-center gap-3">
          <button type="button" onClick={() => setStatus("editing")} className="rounded-xl border border-slate-200 px-5 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50">Edit profile</button>
          <Link href="/dashboard" className="inline-flex items-center rounded-xl bg-[#6558d3] px-5 py-3 text-sm font-semibold text-white hover:bg-[#5548c2]">Return to dashboard <ArrowRight className="ml-2" size={16} aria-hidden /></Link>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="mt-9">
        <p className="text-xs font-bold uppercase tracking-[.16em] text-[#6558d3]">Your career profile</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-slate-950">{savedProfile ? "Update your profile." : "Let’s get to know you."}</h1>
        <p className="mt-3 text-sm leading-6 text-slate-500">{savedProfile ? "These are the details saved to your account. Change anything that is out of date." : "Share a few details so your future resume insights and interview practice are relevant to your goals."}</p>
      </div>
      {canUseLocalDraft && (
        <div className="mt-6 flex flex-col gap-3 rounded-xl bg-[#f6f4ff] p-4 text-sm text-slate-600 sm:flex-row sm:items-center sm:justify-between">
          <p>This browser has details saved from before you had an account.</p>
          <button type="button" onClick={() => setEdits(localDraft)} className="shrink-0 self-start font-semibold text-[#5c4dc7] hover:underline">Use those details</button>
        </div>
      )}
      <form ref={formRef} onSubmit={handleSubmit} noValidate className="mt-8 space-y-5">
        <FormField label="Full name" error={errors.fullName}>
          {(control) => <input {...control} name="fullName" required maxLength={MAX_FIELD_LENGTH} autoComplete="name" value={values.fullName} onChange={(event) => updateField("fullName", event.target.value)} placeholder="Enter your name" />}
        </FormField>
        <FormField label="What role are you targeting?" error={errors.targetRole}>
          {(control) => <input {...control} name="targetRole" required maxLength={MAX_FIELD_LENGTH} autoComplete="off" value={values.targetRole} onChange={(event) => updateField("targetRole", event.target.value)} placeholder="e.g. Frontend Developer" />}
        </FormField>
        <FormField label="Career stage" error={errors.experienceLevel}>
          {(control) => (
            <select {...control} name="experienceLevel" required value={values.experienceLevel} onChange={(event) => updateField("experienceLevel", event.target.value as CandidateProfile["experienceLevel"])}>
              <option value="" disabled>Select career stage</option>
              {CAREER_STAGES.map((stage) => <option key={stage} value={stage}>{stage}</option>)}
            </select>
          )}
        </FormField>
        <FormField label="Country or region" optional>
          {(control) => <input {...control} name="country" maxLength={MAX_FIELD_LENGTH} autoComplete="country-name" value={values.country} onChange={(event) => updateField("country", event.target.value)} placeholder="e.g. India, United States" />}
        </FormField>
        {status === "failed" && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">We couldn’t save your profile. Your changes are still here, so try again in a moment.</p>}
        {status === "signed-out" && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">Your session has ended, so your changes weren’t saved. <Link href="/login?next=/onboarding" className="font-semibold underline">Log in again</Link> to continue.</p>}
        <button type="submit" disabled={pending} className="flex w-full items-center justify-center rounded-xl bg-[#6558d3] px-5 py-3.5 text-sm font-semibold text-white transition hover:bg-[#5548c2] disabled:cursor-wait disabled:opacity-70">{pending ? "Saving…" : <>Save profile <ArrowRight className="ml-2" size={16} aria-hidden /></>}</button>
        <p className="text-center text-xs leading-5 text-slate-500">Your profile is private to your account.</p>
      </form>
    </>
  );
}
