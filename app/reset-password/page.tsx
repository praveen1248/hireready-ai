import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthCard, AuthFormSkeleton } from "@/components/auth/auth-card";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Choose a new password" };

/** Reached from a password reset link, which signs the user in first. */
export default function ResetPasswordPage() {
  return (
    <AuthCard title="Choose a new password." description="Pick something you haven’t used here before." back={{ href: "/dashboard", label: "Back to dashboard" }}>
      <Suspense fallback={<AuthFormSkeleton />}>
        <CurrentUserResetForm />
      </Suspense>
    </AuthCard>
  );
}

async function CurrentUserResetForm() {
  const user = await requireUser();
  return <ResetPasswordForm email={user.email} />;
}
