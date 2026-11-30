"use client";

import type { ReactNode } from "react";
import { Check, type LucideIcon } from "lucide-react";
import { toFa } from "@/lib/utils";

/**
 * Small presentational primitives for the event wizard. They are deliberately
 * scoped to this route: the rest of the dashboard keeps its existing styling.
 * Every colour below is a Tailwind theme token, so the wizard follows the
 * site's light/dark switch instead of carrying a second palette.
 */

export const WIZARD_SURFACE =
  "border-slate-200 bg-white text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";
export const INPUT_WELL =
  "w-full rounded-xl border border-slate-200 bg-slate-50 py-3 text-sm text-slate-900 placeholder:text-slate-400 outline-none transition-all duration-200 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500 dark:focus:ring-blue-500/25";

export function Panel({
  icon: Icon,
  title,
  description,
  aside,
  children,
  className = "",
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`rounded-2xl border ${WIZARD_SURFACE} p-5 shadow-sm shadow-slate-200/60 sm:p-6 dark:shadow-black/20 ${className}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-blue-50 text-blue-700 ring-1 ring-blue-100 dark:bg-blue-950/60 dark:text-blue-300 dark:ring-blue-900">
            <Icon className="h-4 w-4" strokeWidth={2.25} />
          </span>
          <div>
            <h2 className="text-sm font-bold tracking-tight sm:text-base">{title}</h2>
            {description && (
              <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">
                {description}
              </p>
            )}
          </div>
        </div>
        {aside}
      </div>
      <div className="mt-5">{children}</div>
    </section>
  );
}

export function Field({
  label,
  htmlFor,
  required,
  helper,
  counter,
  children,
}: {
  label: string;
  htmlFor?: string;
  required?: boolean;
  helper?: string;
  counter?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <label
          htmlFor={htmlFor}
          className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300"
        >
          {label}
          {required && <span className="ms-1 text-red-600 dark:text-red-400">*</span>}
        </label>
        {counter}
      </div>
      <div className="mt-2">{children}</div>
      {helper && (
        <p className="mt-2 text-[11px] leading-5 text-slate-500 dark:text-slate-400">
          {helper}
        </p>
      )}
    </div>
  );
}

/** A recessed input well with an optional leading icon and trailing unit. */
export function InputWell({
  icon: Icon,
  suffix,
  children,
  className = "",
}: {
  icon?: LucideIcon;
  suffix?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`relative ${className}`}>
      {Icon && (
        <Icon className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
      )}
      {children}
      {suffix && (
        <span className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 font-mono text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
          {suffix}
        </span>
      )}
    </div>
  );
}

/** Live counter pill, e.g. `12 / 80`. */
export function CounterPill({ value, max }: { value: number; max: number }) {
  return (
    <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-[10px] tabular-nums text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400">
      {toFa(value)} / {toFa(max)}
    </span>
  );
}

export function Chip({
  active = false,
  disabled = false,
  onClick,
  children,
  title,
  className = "",
}: {
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
  title?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      aria-pressed={active}
      onClick={onClick}
      className={`shrink-0 rounded-full border px-3 py-1.5 text-[11px] font-bold transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-40 ${
        active
          ? "border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-300"
          : "border-slate-200 bg-slate-50 text-slate-600 hover:border-blue-400 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400 dark:hover:border-blue-600 dark:hover:text-slate-200"
      } ${className}`}
    >
      {children}
    </button>
  );
}

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex w-fit gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-950"
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={`rounded-lg px-4 py-2 text-xs font-bold transition-all duration-200 ${
            value === option.value
              ? "bg-blue-600 text-white shadow-md shadow-blue-600/25"
              : "text-slate-600 hover:text-blue-700 dark:text-slate-400 dark:hover:text-slate-200"
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function CheckLine({ done, children }: { done: boolean; children: ReactNode }) {
  return (
    <li className="flex items-start gap-2.5 text-xs leading-6">
      <span
        className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
          done
            ? "border-emerald-500 bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400"
            : "border-slate-300 text-slate-400 dark:border-slate-700 dark:text-slate-600"
        }`}
      >
        {done && <Check className="h-2.5 w-2.5" strokeWidth={3.5} />}
      </span>
      <span
        className={done ? "text-slate-700 dark:text-slate-300" : "text-slate-500 dark:text-slate-500"}
      >
        {children}
      </span>
    </li>
  );
}
