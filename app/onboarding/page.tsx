import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { BrandLogo } from "@/components/layout/brand-logo";
import { ProfileForm } from "@/components/onboarding/profile-form";
import { requireUser } from "@/lib/auth/session";
import { getCurrentProfile } from "@/lib/profile-data";

export const metadata: Metadata = { title: "Career profile" };

export default function OnboardingPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f7f8fc] px-4 py-10">
      <div className="w-full max-w-2xl">
        <Link href="/dashboard" className="mb-7 inline-flex items-center gap-2 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} aria-hidden /> Back to dashboard</Link>
        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-10">
          <Link href="/" className="inline-flex rounded-xl"><BrandLogo /></Link>
          <Suspense fallback={<div role="status" className="mt-9 h-[34rem] animate-pulse rounded-2xl bg-slate-100"><span className="sr-only">Loading your profile…</span></div>}>
            <CurrentProfileForm />
          </Suspense>
        </div>
      </div>
    </main>
  );
}

async function CurrentProfileForm() {
  const [user, profile] = await Promise.all([requireUser(), getCurrentProfile()]);
  // Keyed by user so one person's unsaved edits never appear for the next person to log in.
  return <ProfileForm key={user.id} savedProfile={profile} />;
}
