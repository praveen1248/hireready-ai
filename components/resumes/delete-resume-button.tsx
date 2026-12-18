"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { deleteResume, RESUME_REMOVED_EVENT } from "@/lib/resumes/upload-client";

export function DeleteResumeButton({ resumeId, filename }: { resumeId: string; filename: string }) {
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function handleClick() {
    if (pending || !window.confirm(`Remove “${filename}”? This can’t be undone.`)) return;
    setError(undefined);
    startTransition(async () => {
      const result = await deleteResume(resumeId);
      startTransition(() => {
        if (!result.ok) {
          setError(result.message);
          return;
        }
        window.dispatchEvent(new Event(RESUME_REMOVED_EVENT));
        router.refresh();
      });
    });
  }

  return (
    <div className="shrink-0 text-right">
      <button type="button" onClick={handleClick} disabled={pending} aria-label={`Remove ${filename}`} className="text-xs font-semibold text-slate-600 hover:text-red-700 hover:underline disabled:cursor-wait disabled:opacity-70">{pending ? "Removing…" : "Remove"}</button>
      {error && <p role="alert" className="mt-1 max-w-48 text-xs text-red-700">{error}</p>}
    </div>
  );
}
