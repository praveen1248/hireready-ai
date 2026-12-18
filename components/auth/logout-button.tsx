"use client";

import { useState } from "react";
import { LogOut } from "lucide-react";

/** A native form post, so the full page load clears everything held in memory for this user. */
export function LogoutButton() {
  const [pending, setPending] = useState(false);
  return (
    <form action="/auth/logout" method="post" onSubmit={() => setPending(true)}>
      <button type="submit" disabled={pending} className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900 disabled:cursor-wait">
        <LogOut size={18} className="shrink-0" aria-hidden />{pending ? "Logging out…" : "Log out"}
      </button>
    </form>
  );
}
