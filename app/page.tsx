import { cacheLife } from "next/cache";
import Link from "next/link";
import { ArrowRight, CheckCircle2, FileCheck2, MessageSquareText, Target } from "lucide-react";
import { BrandLogo } from "@/components/layout/brand-logo";

const navigation = [
  { label: "Features", href: "#features" },
  { label: "How it works", href: "#how-it-works" },
  { label: "About", href: "#about" },
];

const features = [
  { icon: FileCheck2, title: "Resume intelligence", text: "Understand your strengths and make your experience easier for recruiters to scan." },
  { icon: Target, title: "Job match insights", text: "Compare your experience with a role and identify skills to strengthen." },
  { icon: MessageSquareText, title: "Interview practice", text: "Prepare with role-specific questions and actionable answer feedback." },
];

const previewSteps = ["Add your career profile", "Upload your resume", "Practice for your target role"];

async function CopyrightYear() {
  "use cache";
  cacheLife("days");
  return new Date().getFullYear();
}

export default function HomePage() {
  return (
    <div className="min-h-screen overflow-hidden bg-white">
      <a href="#home-content" className="sr-only z-50 rounded-lg bg-white px-4 py-2 text-sm font-semibold text-[#5c4dc7] focus:not-sr-only focus:fixed focus:left-4 focus:top-4">Skip to content</a>
      <header className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-y-4 px-5 py-5 sm:px-6 lg:px-10">
        <Link href="/" className="rounded-xl"><BrandLogo /></Link>
        <nav aria-label="Main" className="order-last flex w-full items-center justify-center gap-8 text-sm font-medium text-slate-600 md:order-none md:w-auto">
          {navigation.map(({ label, href }) => <a key={href} href={href} className="py-1 hover:text-slate-950">{label}</a>)}
        </nav>
        <Link href="/dashboard" className="inline-flex items-center whitespace-nowrap rounded-xl bg-[#6558d3] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#5548c2]"><span className="max-sm:sr-only">Open&nbsp;</span><span className="max-sm:capitalize">dashboard</span><ArrowRight className="ml-1" size={15} aria-hidden /></Link>
      </header>

      <main id="home-content" tabIndex={-1} className="outline-none">
        <section className="relative mx-auto grid max-w-7xl items-center gap-12 px-6 pb-20 pt-10 sm:pt-16 lg:grid-cols-[1.05fr_.95fr] lg:px-10 lg:pb-28 lg:pt-24">
          <div aria-hidden className="absolute -left-32 top-16 h-72 w-72 rounded-full bg-violet-100/70 blur-3xl" />
          <div className="relative">
            <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-violet-100 bg-violet-50 px-3 py-1.5 text-xs font-semibold text-[#5b4cc6]"><span className="h-2 w-2 rounded-full bg-[#7669df]" /> Your AI-powered career companion</div>
            <h1 className="max-w-2xl text-4xl font-bold leading-[1.08] tracking-[-.045em] text-slate-950 sm:text-6xl">Your next opportunity starts with <span className="text-[#6558d3]">being ready.</span></h1>
            <p className="mt-6 max-w-xl text-lg leading-8 text-slate-500">Build a stronger resume, understand your job fit, and prepare for interviews with practical AI guidance.</p>
            <div className="mt-9 flex flex-wrap gap-3">
              <Link href="/onboarding" className="rounded-xl bg-[#6558d3] px-6 py-3.5 text-sm font-semibold text-white shadow-lg shadow-violet-200 transition hover:-translate-y-0.5 hover:bg-[#5548c2]">Get started free <ArrowRight className="ml-2 inline" size={16} aria-hidden /></Link>
              <a href="#features" className="rounded-xl border border-slate-200 px-6 py-3.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">Explore features</a>
            </div>
            <div className="mt-8 flex flex-wrap gap-x-6 gap-y-3 text-xs text-slate-500">
              <span className="flex items-center gap-2"><CheckCircle2 size={15} className="text-emerald-500" aria-hidden /> Practical career guidance</span>
              <span className="flex items-center gap-2"><CheckCircle2 size={15} className="text-emerald-500" aria-hidden /> Built for every career stage</span>
            </div>
          </div>
          <div className="relative rounded-[28px] border border-slate-200 bg-[#fafaff] p-4 shadow-[0_25px_80px_rgba(47,38,110,0.12)] sm:p-6">
            <div className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between gap-3">
                <div><p className="text-xs font-medium text-slate-500">CAREER OVERVIEW</p><h2 className="mt-1 text-xl font-bold text-slate-900">Your preparation hub</h2></div>
                <span className="rounded-lg bg-violet-50 px-3 py-1.5 text-xs font-semibold text-[#6558d3]">Preview</span>
              </div>
              <div className="mt-6 grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-[#f7f6ff] p-4"><FileCheck2 className="text-[#6558d3]" size={20} aria-hidden /><p className="mt-4 text-2xl font-bold text-slate-900">01</p><p className="mt-1 text-xs text-slate-500">Resume workspace</p></div>
                <div className="rounded-xl bg-[#f5f9ff] p-4"><Target className="text-blue-600" size={20} aria-hidden /><p className="mt-4 text-2xl font-bold text-slate-900">02</p><p className="mt-1 text-xs text-slate-500">Job match insights</p></div>
              </div>
              <div className="mt-3 rounded-xl border border-slate-100 p-4">
                <div className="flex items-center justify-between"><p className="text-sm font-semibold text-slate-800">Your next steps</p><span className="text-xs text-slate-500">Getting started</span></div>
                <ol>
                  {previewSteps.map((step, index) => <li key={step} className="mt-4 flex items-center gap-3"><span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-500">{index + 1}</span><span className="text-sm text-slate-600">{step}</span></li>)}
                </ol>
              </div>
            </div>
            <div className="absolute -bottom-12 -left-5 hidden rounded-2xl border border-slate-100 bg-white p-4 shadow-lg sm:block">
              <div className="flex items-center gap-3"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600"><CheckCircle2 size={19} aria-hidden /></span><div><p className="text-xs font-semibold text-slate-800">One step at a time</p><p className="text-[11px] text-slate-500">Make progress with a clear plan</p></div></div>
            </div>
          </div>
        </section>

        <section id="features" className="border-y border-slate-100 bg-[#fafbff] px-6 py-20 lg:px-10">
          <div className="mx-auto max-w-7xl">
            <div className="mx-auto max-w-2xl text-center">
              <p className="text-xs font-bold uppercase tracking-[.18em] text-[#6558d3]">What you can do</p>
              <h2 className="mt-3 text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl">A smarter way to prepare for your next move</h2>
              <p className="mt-4 text-slate-500">The tools you need to understand your experience and prepare with purpose.</p>
            </div>
            <div className="mt-12 grid gap-5 md:grid-cols-3">
              {features.map(({ icon: Icon, title, text }) => (
                <article key={title} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-violet-50 text-[#6558d3]"><Icon size={21} aria-hidden /></span>
                  <h3 className="mt-5 text-lg font-bold text-slate-900">{title}</h3>
                  <p className="mt-2 text-sm leading-6 text-slate-500">{text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="how-it-works" className="mx-auto max-w-7xl px-6 py-20 text-center lg:px-10">
          <p className="text-xs font-bold uppercase tracking-[.18em] text-[#6558d3]">Simple by design</p>
          <h2 className="mt-3 text-3xl font-bold tracking-tight text-slate-950">Start with where you are</h2>
          <p className="mx-auto mt-4 max-w-xl text-slate-500">Set your career goal, add your experience, and choose the preparation that matters most.</p>
          <Link href="/onboarding" className="mt-8 inline-flex items-center rounded-xl bg-[#6558d3] px-6 py-3 text-sm font-semibold text-white hover:bg-[#5548c2]">Set up my profile <ArrowRight className="ml-2" size={16} aria-hidden /></Link>
        </section>
      </main>

      <footer id="about" className="border-t border-slate-100 px-6 py-10 text-center">
        <h2 className="text-sm font-bold text-slate-900">About HireReady AI</h2>
        <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-slate-500">HireReady AI is being built to help candidates at every career stage understand their experience, find the right fit, and walk into interviews prepared.</p>
        <p className="mt-6 text-xs text-slate-500">© <CopyrightYear /> HireReady AI. Prepare smarter. Interview better.</p>
      </footer>
    </div>
  );
}
