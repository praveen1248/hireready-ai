"use client";

import { useEffect, useRef, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ChartNoAxesCombined, CreditCard, FileUser,
  LayoutDashboard, MessagesSquare, Settings, Target, X,
} from "lucide-react";
import { BrandLogo } from "@/components/layout/brand-logo";
import { ComingSoonBadge } from "@/components/ui/coming-soon-badge";

const navigation = [
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { label: "My Progress", href: "/dashboard#progress", icon: ChartNoAxesCombined },
  { label: "My Resume", href: "/dashboard#resume", icon: FileUser, comingSoon: true },
  { label: "Job Match", href: "/dashboard#job-match", icon: Target, comingSoon: true },
  { label: "Interview Prep", href: "/dashboard#interviews", icon: MessagesSquare, comingSoon: true },
];

const upcoming = [
  { label: "Subscription", icon: CreditCard },
  { label: "Settings", icon: Settings },
];

type SidebarProps = { id: string; open: boolean; onClose: () => void; journey: ReactNode; account: ReactNode };

export function Sidebar({ id, open, onClose, journey, account }: SidebarProps) {
  const pathname = usePathname();
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    closeButtonRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  return (
    <>
      {open && <div aria-hidden onClick={onClose} className="fixed inset-0 z-40 bg-slate-950/30 lg:hidden" />}
      {/* `invisible` keeps the closed mobile menu out of the tab order. */}
      <aside id={id} aria-label="Workspace" className={`fixed inset-y-0 left-0 z-50 flex w-[260px] flex-col overflow-y-auto border-r border-[#e8eaf1] bg-white px-5 py-6 transition-transform lg:visible lg:translate-x-0 ${open ? "translate-x-0" : "invisible -translate-x-full"}`}>
        <div className="mb-8 flex items-center justify-between">
          <Link href="/" onClick={onClose} className="rounded-xl"><BrandLogo /></Link>
          <button ref={closeButtonRef} type="button" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 lg:hidden" onClick={onClose} aria-label="Close menu"><X size={19} aria-hidden /></button>
        </div>

        <p className="mb-3 px-3 text-[10px] font-bold uppercase tracking-[.16em] text-slate-500">Workspace</p>
        <nav aria-label="Workspace" className="space-y-1">
          {navigation.map(({ label, href, icon: Icon, comingSoon }) => {
            const active = href === pathname;
            return (
              <Link key={label} href={href} onClick={onClose} aria-current={active ? "page" : undefined} className={`flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium transition ${active ? "bg-[#f0edff] text-[#5c4dc7]" : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"}`}>
                <Icon size={18} strokeWidth={1.8} className="shrink-0" aria-hidden /><span className="flex-1">{label}</span>{comingSoon && <ComingSoonBadge compact />}
              </Link>
            );
          })}
        </nav>

        <div className="mt-auto space-y-1 pt-6">
          {journey}
          {upcoming.map(({ label, icon: Icon }) => (
            <div key={label} className="flex items-center gap-3 px-3 py-3 text-sm text-slate-500"><Icon size={18} className="shrink-0" aria-hidden /><span className="flex-1">{label}</span><ComingSoonBadge compact /></div>
          ))}
          {account}
        </div>
      </aside>
    </>
  );
}
