import { BriefcaseBusiness } from "lucide-react";

export function BrandLogo() {
  return (
    <span className="flex items-center gap-3">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#6558d3] text-white"><BriefcaseBusiness size={21} aria-hidden /></span>
      <span className="whitespace-nowrap text-lg font-bold tracking-tight">HireReady <span className="text-[#6558d3]">AI</span></span>
    </span>
  );
}
