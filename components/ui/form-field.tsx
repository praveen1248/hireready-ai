import { useId, type ReactNode } from "react";

type ControlProps = {
  id: string;
  className: string;
  "aria-invalid": boolean;
  "aria-describedby": string | undefined;
};

type FormFieldProps = {
  label: string;
  optional?: boolean;
  hint?: string;
  error?: string;
  children: (control: ControlProps) => ReactNode;
};

export function FormField({ label, optional = false, hint, error, children }: FormFieldProps) {
  const id = useId();
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const stateStyles = error
    ? "border-red-500 focus:border-red-500 focus:ring-red-100"
    : "border-slate-300 focus:border-[#6558d3] focus:ring-violet-200";

  return (
    <div>
      <label htmlFor={id} className="mb-2 block text-sm font-semibold text-slate-700">
        {label} {optional && <span className="font-normal text-slate-500">(optional)</span>}
      </label>
      {children({
        id,
        // 16px text on small screens stops iOS from zooming into the field.
        className: `w-full rounded-xl border bg-white px-4 py-3 text-base outline-none transition placeholder:text-slate-500 focus:ring-4 sm:text-sm ${stateStyles}`,
        "aria-invalid": Boolean(error),
        "aria-describedby": error ? errorId : hint ? hintId : undefined,
      })}
      {hint && !error && <p id={hintId} className="mt-2 text-xs text-slate-500">{hint}</p>}
      {error && <p id={errorId} className="mt-2 text-sm text-red-700">{error}</p>}
    </div>
  );
}
