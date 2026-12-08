import { useId } from "react";
import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";

export const controlClass =
  "w-full rounded-2xl border-2 border-bottle/12 bg-white px-4 py-3.5 text-base text-bottle placeholder:text-bottle/35 transition focus:border-pay focus:outline-none focus:ring-4 focus:ring-pay/25 disabled:opacity-60";

interface FieldShellProps {
  label: string;
  hint?: string;
  error?: string | null;
  htmlFor: string;
  children: ReactNode;
}

function FieldShell({ label, hint, error, htmlFor, children }: FieldShellProps) {
  return (
    <div>
      <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-semibold">
        {label}
      </label>
      {children}
      {error ? (
        <p className="mt-1.5 text-sm font-medium text-coral" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1.5 text-sm text-bottle-soft">{hint}</p>
      ) : null}
    </div>
  );
}

type Shared = { label: string; hint?: string; error?: string | null };

export function TextField({ label, hint, error, className = "", ...rest }: Shared & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <FieldShell label={label} hint={hint} error={error} htmlFor={id}>
      <input id={id} className={`${controlClass} ${className}`} aria-invalid={error ? true : undefined} {...rest} />
    </FieldShell>
  );
}

export function TextArea({ label, hint, error, className = "", ...rest }: Shared & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = useId();
  return (
    <FieldShell label={label} hint={hint} error={error} htmlFor={id}>
      <textarea id={id} className={`${controlClass} resize-none ${className}`} aria-invalid={error ? true : undefined} {...rest} />
    </FieldShell>
  );
}

const CHEVRON = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%230b3d33' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E")`;

export function SelectField({ label, hint, error, className = "", children, ...rest }: Shared & SelectHTMLAttributes<HTMLSelectElement>) {
  const id = useId();
  return (
    <FieldShell label={label} hint={hint} error={error} htmlFor={id}>
      <select id={id} className={`${controlClass} appearance-none bg-[length:1.1rem] bg-[right_1rem_center] bg-no-repeat pr-11 ${className}`} style={{ backgroundImage: CHEVRON }} {...rest}>
        {children}
      </select>
    </FieldShell>
  );
}

// A message shown above a form when something went wrong
export function FormError({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-2xl border-2 border-coral/30 bg-coral/8 px-4 py-3 text-sm font-medium text-coral" role="alert">
      {children}
    </p>
  );
}