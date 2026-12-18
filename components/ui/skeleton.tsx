/** Decorative placeholder. Pair it with one `role="status"` message per page. */
export function Skeleton({ className }: { className: string }) {
  return <div aria-hidden className={`animate-pulse rounded-2xl bg-slate-200/60 ${className}`} />;
}
