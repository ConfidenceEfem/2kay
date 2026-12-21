import { useId } from "react";

interface PinInputProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  length?: number;
}

// Four boxes that look separate but are one real input, so paste, autofill and screen readers all work
export default function PinInput({ label, value, onChange, hint, length = 4 }: PinInputProps) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-3 block text-sm font-bold">{label}</label>
      <div className="group relative inline-flex gap-3">
        {Array.from({ length }, (_, i) => (
          <span
            key={i}
            aria-hidden="true"
            className={`grid size-[3.75rem] place-items-center rounded-[1.125rem] border-2 bg-white transition-colors sm:size-16 ${i === value.length ? "border-line group-focus-within:border-pay group-focus-within:ring-4 group-focus-within:ring-pay/25" : "border-line"}`}
          >
            {i < value.length && <span className="size-3 rounded-full bg-bottle" />}
          </span>
        ))}
        <input
          id={id}
          type="password"
          inputMode="numeric"
          autoComplete="off"
          maxLength={length}
          required
          value={value}
          onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, length))}
          className="absolute inset-0 h-full w-full cursor-text opacity-0"
        />
      </div>
      {hint && <p className="mt-3 text-sm text-bottle-soft">{hint}</p>}
    </div>
  );
}