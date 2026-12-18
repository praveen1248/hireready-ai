"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, FileUp, LoaderCircle } from "lucide-react";
import { RESUME_ACCEPT } from "@/lib/resumes/file-rules";
import type { UploadTicket } from "@/lib/resumes/service";
import { discardTicket, RESUME_REMOVED_EVENT, uploadResume, type ReadState, type UploadStage } from "@/lib/resumes/upload-client";

type State =
  | { status: "idle" }
  | { status: "busy"; filename: string; stage: UploadStage }
  | { status: "done"; filename: string; resume: ReadState }
  | { status: "signed-out" }
  | { status: "error"; message: string; retry?: { file: File; ticket?: UploadTicket } };

const STAGE_LABELS: Record<UploadStage, string> = {
  preparing: "Preparing your upload…",
  uploading: "Uploading…",
  verifying: "Reading your resume…",
};

export function ResumeUploader() {
  const [state, setState] = useState<State>({ status: "idle" });
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  // State updates are too late to stop two events fired in quick succession.
  const busyRef = useRef(false);
  const router = useRouter();
  const busy = state.status === "busy";
  const clearSuccess = useCallback(() => setState((current) => (current.status === "done" ? { status: "idle" } : current)), []);

  // Next.js keeps this page mounted while hidden, so clear the old result on leaving.
  useLayoutEffect(() => clearSuccess, [clearSuccess]);

  useEffect(() => {
    window.addEventListener(RESUME_REMOVED_EVENT, clearSuccess);
    return () => window.removeEventListener(RESUME_REMOVED_EVENT, clearSuccess);
  }, [clearSuccess]);

  useEffect(() => {
    if (!busy) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

  async function start(file: File, ticket?: UploadTicket) {
    if (busyRef.current) return;
    busyRef.current = true;
    // A different file replaces one that could still have been retried.
    if (!ticket && state.status === "error" && state.retry?.ticket) discardTicket(state.retry.ticket);
    setState({ status: "busy", filename: file.name, stage: "preparing" });

    try {
      const outcome = await uploadResume(file, ticket, (stage) => setState({ status: "busy", filename: file.name, stage }));
      if (outcome.status === "done") setState({ status: "done", filename: file.name, resume: outcome.resume });
      else if (outcome.status === "signed-out") setState({ status: "signed-out" });
      else {
        const { message, retryable, ticket: nextTicket } = outcome;
        setState({ status: "error", message, retry: retryable ? { file, ticket: nextTicket } : undefined });
      }
    } catch {
      setState({ status: "error", message: "Something went wrong. Try again in a moment.", retry: { file } });
    } finally {
      busyRef.current = false;
      router.refresh();
    }
  }

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // Lets the same file be chosen again after an error.
    event.target.value = "";
    if (file) void start(file);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    if (busyRef.current) return;
    const { files } = event.dataTransfer;
    if (files.length > 1) setState({ status: "error", message: "Upload one file at a time." });
    else if (files[0]) void start(files[0]);
  }

  return (
    <div>
      <div
        onDragOver={(event) => { event.preventDefault(); if (!busy) setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`rounded-xl border border-dashed px-5 py-7 text-center transition ${dragging ? "border-[#6558d3] bg-violet-50" : "border-slate-300 bg-slate-50/60"}`}
      >
        <span className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-violet-50 text-[#6558d3]">
          {busy ? <LoaderCircle size={19} className="animate-spin" aria-hidden /> : <FileUp size={19} aria-hidden />}
        </span>
        <input ref={inputRef} type="file" accept={RESUME_ACCEPT} onChange={handleChange} hidden aria-label="Resume file" />
        <button type="button" aria-disabled={busy} aria-describedby="resume-upload-hint" onClick={() => { if (!busyRef.current) inputRef.current?.click(); }} className="mt-4 inline-flex items-center justify-center rounded-xl bg-[#6558d3] px-5 py-3 text-sm font-semibold text-white hover:bg-[#5548c2] aria-disabled:cursor-wait aria-disabled:opacity-70">
          {busy ? STAGE_LABELS[state.stage] : "Choose a file"}
        </button>
        <p id="resume-upload-hint" className="mt-3 text-xs text-slate-500">{busy ? <span className="[overflow-wrap:anywhere]">{state.filename}</span> : "or drop it here. PDF or DOCX, up to 5 MB."}</p>
      </div>

      <div role="status">
        {busy && <span className="sr-only">{STAGE_LABELS[state.stage]}</span>}
        {state.status === "done" && (
          <p className="mt-4 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            <CheckCircle2 size={18} className="mt-0.5 shrink-0" aria-hidden /><span className="min-w-0 [overflow-wrap:anywhere]">{state.resume === "ready" ? `${state.filename} is uploaded and ready.` : `${state.filename} is uploaded. We’re still reading it. Check again below in a few minutes.`}</span>
          </p>
        )}
      </div>
      {state.status === "error" && (
        <div role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {state.message}
          {state.retry && <button type="button" onClick={() => { if (state.retry) void start(state.retry.file, state.retry.ticket); }} className="ml-2 font-semibold underline">Try again</button>}
        </div>
      )}
      {state.status === "signed-out" && (
        <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">Your session has ended, so the upload stopped. <Link href="/login?next=/dashboard" className="font-semibold underline">Log in again</Link> to continue.</p>
      )}
    </div>
  );
}
