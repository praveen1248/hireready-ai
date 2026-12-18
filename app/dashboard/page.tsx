import type { Metadata } from "next";
import { Suspense } from "react";
import { FileCheck2, MessagesSquare, Sparkles, Target } from "lucide-react";
import { AccountSummary, HeaderAvatar, JourneyCard } from "@/components/dashboard/account-panels";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { NextSteps } from "@/components/dashboard/next-steps";
import { ProfileStat } from "@/components/dashboard/profile-stat";
import { ProfileSummary } from "@/components/dashboard/profile-summary";
import { StatCard } from "@/components/dashboard/stat-card";
import { WelcomeSection } from "@/components/dashboard/welcome-section";
import { ProfileAvatar } from "@/components/layout/profile-avatar";
import { ResumePanel } from "@/components/resumes/resume-panel";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Dashboard" };

/** The layout is static; each piece that needs the signed-in user streams in separately. */
export default function DashboardPage() {
  return (
    <DashboardShell
      avatar={<Suspense fallback={<ProfileAvatar />}><HeaderAvatar /></Suspense>}
      journey={<Suspense fallback={<Skeleton className="mb-5 h-32" />}><JourneyCard /></Suspense>}
      account={<Suspense fallback={<Skeleton className="mt-4 h-24" />}><AccountSummary /></Suspense>}
    >
      <Suspense fallback={<><p role="status" className="sr-only">Loading your dashboard…</p><Skeleton className="h-32" /></>}><WelcomeSection /></Suspense>

      <section aria-label="Activity summary" className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Suspense fallback={<Skeleton className="h-[138px]" />}><ProfileStat /></Suspense>
        <StatCard label="Resume analyses" value="0" helper="Resume analysis is coming soon" icon={FileCheck2} />
        <StatCard label="Job matches" value="0" helper="Job matching is coming soon" icon={Target} />
        <StatCard label="Practice sessions" value="0" helper="Interview practice is coming soon" icon={MessagesSquare} />
      </section>

      <div className="mt-8 grid items-start gap-6 xl:grid-cols-[1.5fr_1fr]">
        <div className="space-y-6">
          <section id="resume" aria-labelledby="resume-heading" className="scroll-mt-24 rounded-2xl border border-[#e8eaf1] bg-white p-5 shadow-[0_2px_10px_rgba(25,35,65,0.025)] sm:p-6">
            <h2 id="resume-heading" className="text-base font-bold text-slate-900">Your resume</h2>
            <p className="mb-5 mt-1 text-xs text-slate-500">Private to your account. Resume analysis is coming soon.</p>
            <Suspense fallback={<Skeleton className="h-48" />}><ResumePanel /></Suspense>
          </section>
          <Suspense fallback={<Skeleton className="h-[37rem]" />}><NextSteps /></Suspense>
        </div>
        <div className="space-y-6">
          <section className="rounded-2xl bg-gradient-to-br from-[#6558d3] to-[#7265da] p-6 text-white shadow-lg shadow-violet-100">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15"><Sparkles size={20} aria-hidden /></div>
            <h2 className="mt-5 text-lg font-bold">A little progress goes a long way.</h2>
            <p className="mt-2 text-sm leading-6">Your career goals come first. As new tools arrive, HireReady AI will use them to make your preparation more relevant.</p>
          </section>
          <Suspense fallback={<Skeleton className="h-72" />}><ProfileSummary /></Suspense>
        </div>
      </div>
      <p className="mt-10 text-center text-xs text-slate-500">HireReady AI provides preparation guidance. It does not guarantee job offers or interview outcomes.</p>
    </DashboardShell>
  );
}
