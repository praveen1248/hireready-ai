"use client";

import { useEffect } from "react";
import Link from "next/link";

export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f7f8fc] px-4 py-10">
      <div role="alert" className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 text-center shadow-sm sm:p-10">
        <h1 className="text-2xl font-bold text-slate-950">We couldn’t load this page</h1>
        <p className="mt-3 text-sm leading-6 text-slate-500">Your saved details haven’t been changed. Try again in a moment.</p>
        <div className="mt-7 flex flex-wrap justify-center gap-3">
          <Link href="/" className="rounded-xl border border-slate-200 px-5 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50">Go to home</Link>
          <button type="button" onClick={() => retry()} className="rounded-xl bg-[#6558d3] px-5 py-3 text-sm font-semibold text-white hover:bg-[#5548c2]">Try again</button>
        </div>
      </div>
    </main>
  );
}
