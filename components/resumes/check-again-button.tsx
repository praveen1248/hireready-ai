"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { checkResume } from "@/lib/resumes/upload-client";

export function CheckAgainButton({ resumeId, filename }: { resumeId: string; filename: string }) {
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function handleClick() {
    if (pending) return;
    setMessage(null);
    startTransition(async () => {
      const result = await checkResume(resumeId);
      startTransition(() => {
        setMessage(result);
        router.refresh();
      });
    });
  }

  return (
    <>
      <button type="button" onClick={handleClick} disabled={pending} aria-label={`Check ${filename} again`} className="font-semibold text-[#6558d3] hover:underline disabled:cursor-wait disabled:opacity-70">{pending ? "Checking…" : "Check again"}</button>
      <span role="status" className="block">{message}</span>
    </>
  );
}
