"use client";

import clsx from "clsx";
import { useId, type ComponentProps, type ReactNode } from "react";
import { Tr } from "@/components/i18n/tr";

export type Tone = "dark" | "light";

const control = {
  dark: "bg-ink-900/80 text-ink-50 ring-1 ring-white/10 placeholder:text-ink-400 hover:ring-white/20 focus:ring-2 focus:ring-volt-400",
  light: "bg-white text-ink-900 ring-1 ring-ink-200 placeholder:text-ink-300 hover:ring-ink-300 focus:ring-2 focus:ring-ink-900",
};
const invalidRing = "ring-2 ring-danger-500 hover:ring-danger-500";

export function controlClass(tone: Tone, invalid?: boolean, extra?: string) {
  return clsx(
    "block w-full rounded-xl px-4 text-[15px] outline-none transition-shadow duration-150 disabled:opacity-60",
    control[tone],
    invalid && invalidRing,
    extra,
  );
}

interface FieldProps {
  label: string;
  hint?: ReactNode;
  error?: string;
  tone?: Tone;
  optional?: boolean;
  className?: string;
  children: (props: { id: string; "aria-invalid"?: boolean; "aria-describedby"?: string }) => ReactNode;
}

export function Field({ label, hint, error, tone = "dark", optional, className, children }: FieldProps) {
  const id = useId();
  const descId = `${id}-desc`;
  return (
    <div className={clsx("space-y-1.5", className)}>
      <label htmlFor={id} className={clsx("flex items-baseline justify-between text-sm font-medium", tone === "dark" ? "text-ink-100" : "text-ink-800")}>
        <Tr>{label}</Tr>
        {optional && <span className={clsx("text-xs font-normal", tone === "dark" ? "text-ink-400" : "text-ink-400")}><Tr>{"Optional"}</Tr></span>}
      </label>
      {children({ id, "aria-invalid": error ? true : undefined, "aria-describedby": error || hint ? descId : undefined })}
      {error ? (
        <p id={descId} className="text-[13px] font-medium text-danger-500" role="alert"><Tr>{error}</Tr></p>
      ) : hint ? (
        <p id={descId} className={clsx("text-[13px]", tone === "dark" ? "text-ink-400" : "text-ink-500")}><Tr>{hint}</Tr></p>
      ) : null}
    </div>
  );
}

export function Input({ tone = "dark", invalid, className, ...rest }: ComponentProps<"input"> & { tone?: Tone; invalid?: boolean }) {
  return <input className={controlClass(tone, invalid, clsx("h-12", className))} {...rest} />;
}

export function Textarea({ tone = "dark", invalid, className, ...rest }: ComponentProps<"textarea"> & { tone?: Tone; invalid?: boolean }) {
  return <textarea className={controlClass(tone, invalid, clsx("min-h-28 py-3 leading-relaxed", className))} {...rest} />;
}

export function Select({ tone = "dark", invalid, className, children, ...rest }: ComponentProps<"select"> & { tone?: Tone; invalid?: boolean }) {
  return (
    <div className="relative">
      <select className={controlClass(tone, invalid, clsx("h-12 appearance-none pe-10", className))} {...rest}>
        {children}
      </select>
      <svg aria-hidden className="pointer-events-none absolute end-4 top-1/2 size-4 -translate-y-1/2 opacity-60" viewBox="0 0 16 16" fill="none">
        <path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  );
}

export function Checkbox({ label, tone = "dark", error, ...rest }: Omit<ComponentProps<"input">, "type"> & { label: ReactNode; tone?: Tone; error?: string }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="flex cursor-pointer items-start gap-3 text-sm leading-relaxed">
        <input
          id={id}
          type="checkbox"
          className={clsx(
            "mt-0.5 size-5 shrink-0 cursor-pointer rounded-md",
            tone === "dark" ? "accent-volt-400" : "accent-ink-900",
          )}
          aria-invalid={error ? true : undefined}
          {...rest}
        />
        <span className={tone === "dark" ? "text-ink-200" : "text-ink-700"}><Tr>{label}</Tr></span>
      </label>
      {error && <p className="mt-1 ps-8 text-[13px] font-medium text-danger-500" role="alert"><Tr>{error}</Tr></p>}
    </div>
  );
}
