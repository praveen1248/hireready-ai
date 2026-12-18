import { Suspense } from "react";
import { AuthCard, AuthFormSkeleton } from "@/components/auth/auth-card";
import { AuthForm } from "@/components/auth/auth-form";
import { getSafeNextPath } from "@/lib/auth/routes";

export type AuthSearchParams = Promise<Record<string, string | string[] | undefined>>;

type AuthPageProps = { mode: "login" | "register"; title: string; description: string; searchParams: AuthSearchParams };

export function AuthPage({ mode, title, description, searchParams }: AuthPageProps) {
  return (
    <AuthCard title={title} description={description}>
      <Suspense fallback={<AuthFormSkeleton />}>
        <AuthFormWithParams mode={mode} searchParams={searchParams} />
      </Suspense>
    </AuthCard>
  );
}

async function AuthFormWithParams({ mode, searchParams }: Pick<AuthPageProps, "mode" | "searchParams">) {
  const { next, error } = await searchParams;
  const notice = error === "callback"
    ? "That link didn’t work. Links only work in the browser you requested them from, and only the most recent one. If you were confirming your email, it may already be confirmed, so try logging in."
    : undefined;
  return <AuthForm mode={mode} next={getSafeNextPath(next)} notice={notice} />;
}
