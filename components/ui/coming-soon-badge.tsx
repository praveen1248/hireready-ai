/** `compact` shortens the visible text for tight spaces; screen readers still get the full phrase. */
export function ComingSoonBadge({ compact = false }: { compact?: boolean }) {
  return (
    <span className="shrink-0 whitespace-nowrap rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
      {compact ? <><span className="sr-only">Coming </span><span className="capitalize">soon</span></> : "Coming soon"}
    </span>
  );
}
