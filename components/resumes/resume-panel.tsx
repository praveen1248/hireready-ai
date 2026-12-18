import { FileText } from "lucide-react";
import { CheckAgainButton } from "@/components/resumes/check-again-button";
import { DeleteResumeButton } from "@/components/resumes/delete-resume-button";
import { ResumeUploader } from "@/components/resumes/resume-uploader";
import { requireUser } from "@/lib/auth/session";
import { listResumes, type ResumeRecord, type ResumeStatus } from "@/lib/resumes/data";
import { getFailureMessage } from "@/lib/resumes/messages";

const UPLOADED_BADGE = { label: "Uploaded", className: "bg-sky-50 text-sky-800" };
const STATUS_BADGES: Record<ResumeStatus, { label: string; className: string }> = {
  pending_upload: { label: "Not finished", className: "bg-amber-50 text-amber-800" },
  processing: { label: "Reading", className: "bg-violet-50 text-[#5548c2]" },
  ready: { label: "Ready", className: "bg-emerald-50 text-emerald-700" },
  failed: { label: "Failed", className: "bg-red-50 text-red-700" },
};

export async function ResumePanel() {
  const [user, resumes] = await Promise.all([requireUser(), listResumes()]);
  return (
    <>
      {/* Keyed by user so one person's file name never appears for the next person to log in. */}
      <ResumeUploader key={user.id} />
      {resumes.length > 0 && (
        <ul aria-label="Your resumes" className="mt-5 divide-y divide-slate-100">
          {resumes.map((resume) => <ResumeItem key={resume.id} resume={resume} />)}
        </ul>
      )}
    </>
  );
}

function ResumeItem({ resume }: { resume: ResumeRecord }) {
  const badge = resume.stalled ? UPLOADED_BADGE : STATUS_BADGES[resume.status];
  return (
    <li className="flex items-start gap-3 py-3">
      <FileText size={18} className="mt-0.5 shrink-0 text-slate-400" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-slate-800 [overflow-wrap:anywhere]">{resume.filename}</p>
        <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <span className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${badge.className}`}>{badge.label}</span>
          {formatSize(resume.sizeBytes)}
        </p>
        {resume.status === "failed" && <p className="mt-1 text-xs leading-5 text-slate-500">{getFailureMessage(resume.failureCode)}</p>}
        {resume.status === "processing" && (
          <div className="mt-1 text-xs leading-5 text-slate-500">
            {resume.stalled ? "Your file is safe, but reading it was interrupted." : "We’re reading this resume. It usually takes a few seconds."}{" "}
            <CheckAgainButton resumeId={resume.id} filename={resume.filename} />
          </div>
        )}
      </div>
      <DeleteResumeButton resumeId={resume.id} filename={resume.filename} />
    </li>
  );
}

function formatSize(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
