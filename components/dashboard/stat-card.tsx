import type { LucideIcon } from "lucide-react";

type StatCardProps = { label: string; value: string; helper: string; icon: LucideIcon };

export function StatCard({ label, value, helper, icon: Icon }: StatCardProps) {
  return (
    <div className="rounded-2xl border border-[#e9ebf2] bg-white p-5 shadow-[0_2px_10px_rgba(25,35,65,0.025)]">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0"><p className="text-sm font-medium text-slate-500">{label}</p><p className="mt-3 text-3xl font-bold tracking-tight text-slate-900">{value}</p></div>
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#f1efff] text-[#6558d3]"><Icon size={19} aria-hidden /></span>
      </div>
      <p className="mt-3 text-xs text-slate-500">{helper}</p>
    </div>
  );
}
