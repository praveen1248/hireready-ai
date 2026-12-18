import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { FreshOnNavigation } from "@/components/auth/fresh-on-navigation";
import { BrandLogo } from "@/components/layout/brand-logo";

type AuthCardProps = {
  title: string;
  description: string;
  back?: { href: string; label: string };
  children: ReactNode;
};

/** The shared frame for login, registration and password recovery. */
export function AuthCard({ title, description, back = { href: "/", label: "Back to home" }, children }: AuthCardProps) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f7f8fc] px-4 py-10">
      <div className="w-full max-w-md">
        <Link href={back.href} className="mb-7 inline-flex items-center gap-2 text-sm font-medium text-slate-500 hover:text-slate-900"><ArrowLeft size={16} aria-hidden /> {back.label}</Link>
        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-10">
          <BrandLogo />
          <h1 className="mt-9 text-3xl font-bold tracking-tight text-slate-950">{title}</h1>
          <p className="mt-3 text-sm leading-6 text-slate-500">{description}</p>
          <FreshOnNavigation>{children}</FreshOnNavigation>
        </div>
      </div>
    </main>
  );
}

export function AuthFormSkeleton() {
  return <div aria-hidden className="mt-8 h-80 animate-pulse rounded-2xl bg-slate-100" />;
}
