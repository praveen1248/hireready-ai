import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthCard, AuthFormSkeleton } from "@/components/auth/auth-card";
import type { AuthSearchParams } from "@/components/auth/auth-page";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";

export const metadata: Metadata = { title: "Reset your password" };

export default function ForgotPasswordPage({ searchParams }: { searchParams: AuthSearchParams }) {
  return (
    <AuthCard title="Reset your password." description="Enter the email you registered with and we’ll send you a link to choose a new password." back={{ href: "/login", label: "Back to log in" }}>
      <Suspense fallback={<AuthFormSkeleton />}>
        <ForgotPasswordFormWithParams searchParams={searchParams} />
      </Suspense>
    </AuthCard>
  );
}

async function ForgotPasswordFormWithParams({ searchParams }: { searchParams: AuthSearchParams }) {
  const { error } = await searchParams;
  const notice = error === "link"
    ? "That reset link has expired or was opened in a different browser. Request a new one below."
    : undefined;
  return <ForgotPasswordForm notice={notice} />;
}
