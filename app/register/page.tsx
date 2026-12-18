import type { Metadata } from "next";
import { AuthPage, type AuthSearchParams } from "@/components/auth/auth-page";

export const metadata: Metadata = { title: "Create your account" };

export default function RegisterPage({ searchParams }: { searchParams: AuthSearchParams }) {
  return <AuthPage mode="register" title="Create your account." description="Your account keeps your career profile private and available wherever you log in." searchParams={searchParams} />;
}
