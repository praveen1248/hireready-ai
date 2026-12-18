"use client";

import { Fragment, type ReactNode } from "react";
import { useRouter } from "next/navigation";

/**
 * Next.js keeps pages mounted while hidden, so a form would come back showing an old error
 * or "email sent" message. This starts it fresh on each visit, but keeps it on Back/Forward.
 */
export function FreshOnNavigation({ children }: { children: ReactNode }) {
  const { bfcacheId } = useRouter();
  return <Fragment key={bfcacheId}>{children}</Fragment>;
}
