import { Suspense } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AuthForm } from "@/components/auth/auth-form";
import { BrandLogo } from "@/components/layout/brand-logo";
import { getSafeNextPath } from "@/lib/auth/routes";

export type AuthSearchParams = Promise<Record<string, string | string[] | undefined>>;

type AuthPageProps = { mode: "login" | "register"; title: string; description: string; searchParams: AuthSearchParams };

export function AuthPage({ mode, title, description, searchParams }: AuthPageProps) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f7f8fc] px-4 py-10">
      <div className="w-full max-w-md">
        <Link href="/" className="mb-7 inline-flex items-center gap-2 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} aria-hidden /> Back to home</Link>
        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-10">
          <BrandLogo />
          <h1 className="mt-9 text-3xl font-bold tracking-tight text-slate-950">{title}</h1>
          <p className="mt-3 text-sm leading-6 text-slate-500">{description}</p>
          <Suspense fallback={<div aria-hidden className="mt-8 h-80 animate-pulse rounded-2xl bg-slate-100" />}>
            <AuthFormWithParams mode={mode} searchParams={searchParams} />
          </Suspense>
        </div>
      </div>
    </main>
  );
}

async function AuthFormWithParams({ mode, searchParams }: Pick<AuthPageProps, "mode" | "searchParams">) {
  const { next, error } = await searchParams;
  const notice = error === "callback"
    ? "We couldn’t finish signing you in from that link. If you were confirming your email, it may already be confirmed, so try logging in."
    : undefined;
  return <AuthForm mode={mode} next={getSafeNextPath(next)} notice={notice} />;
}
