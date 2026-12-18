"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Bell, Menu } from "lucide-react";
import { Sidebar } from "@/components/layout/sidebar";

const SIDEBAR_ID = "dashboard-sidebar";

type DashboardShellProps = { avatar: ReactNode; journey: ReactNode; account: ReactNode; children: ReactNode };

export function DashboardShell({ avatar, journey, account, children }: DashboardShellProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const closeMenu = useCallback(() => setMenuOpen(false), []);

  // Next.js keeps this page mounted while hidden, so don't return to an open menu.
  useLayoutEffect(() => closeMenu, [closeMenu]);

  useEffect(() => {
    if (!menuOpen) return;
    const menuButton = menuButtonRef.current;
    // The sidebar is always visible from `lg` up, so the overlay state must not outlive a resize.
    const desktop = window.matchMedia("(min-width: 64rem)");
    desktop.addEventListener("change", closeMenu);
    return () => {
      desktop.removeEventListener("change", closeMenu);
      menuButton?.focus({ preventScroll: true });
    };
  }, [menuOpen, closeMenu]);

  return (
    <div className="min-h-screen bg-[#f7f8fc]">
      <a href="#dashboard-content" className="sr-only z-[60] rounded-lg bg-white px-4 py-2 text-sm font-semibold text-[#5c4dc7] focus:not-sr-only focus:fixed focus:left-4 focus:top-4">Skip to content</a>
      <Sidebar id={SIDEBAR_ID} open={menuOpen} onClose={closeMenu} journey={journey} account={account} />
      <div inert={menuOpen} className="min-h-screen lg:pl-[260px]">
        <header className="sticky top-0 z-30 flex h-[72px] items-center justify-between border-b border-[#e8eaf1] bg-white/90 px-5 backdrop-blur lg:px-9">
          <div className="flex items-center gap-3">
            <button ref={menuButtonRef} type="button" onClick={() => setMenuOpen(true)} className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden" aria-label="Open navigation" aria-expanded={menuOpen} aria-controls={SIDEBAR_ID}><Menu size={21} aria-hidden /></button>
            <div><p className="text-xs text-slate-500">Workspace / Overview</p><p className="text-sm font-semibold text-slate-800">Dashboard</p></div>
          </div>
          <div className="flex items-center gap-3">
            <button type="button" disabled aria-label="Notifications (coming soon)" title="Notifications (coming soon)" className="cursor-not-allowed rounded-xl border border-slate-200 p-2.5 text-slate-400"><Bell size={17} aria-hidden /></button>
            {avatar}
          </div>
        </header>
        <main id="dashboard-content" tabIndex={-1} className="mx-auto max-w-7xl scroll-mt-24 px-5 py-8 outline-none lg:px-9 lg:py-10">{children}</main>
      </div>
    </div>
  );
}
