import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Link } from "react-router-dom";
import type { LinkProps } from "react-router-dom";

type Variant = "primary" | "dark" | "outline" | "ghost";
type Size = "md" | "lg";

const VARIANTS: Record<Variant, string> = {
  primary: "bg-pay text-bottle shadow-[0_10px_24px_-10px_rgb(21_206_165/0.9)] hover:bg-pay-deep hover:-translate-y-0.5",
  dark: "bg-bottle text-white hover:bg-[#08302a] hover:-translate-y-0.5",
  outline: "border-2 border-bottle text-bottle hover:bg-bottle hover:text-white",
  ghost: "text-bottle hover:bg-bottle/8",
};

const SIZES: Record<Size, string> = {
  md: "h-11 px-5 text-[0.95rem]",
  lg: "h-14 px-8 text-base",
};

export function buttonClass({ variant = "primary", size = "md", full = false }: { variant?: Variant; size?: Size; full?: boolean } = {}) {
  return [
    "inline-flex items-center justify-center gap-2 rounded-full font-semibold transition duration-200",
    "disabled:pointer-events-none disabled:opacity-50",
    VARIANTS[variant],
    SIZES[size],
    full ? "w-full" : "",
  ].join(" ");
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  full?: boolean;
  loading?: boolean;
  children: ReactNode;
}

export default function Button({ variant, size, full, loading = false, className = "", children, disabled, ...rest }: ButtonProps) {
  return (
    <button className={`${buttonClass({ variant, size, full })} ${className}`} disabled={disabled || loading} {...rest}>
      {loading && <span className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true" />}
      {children}
    </button>
  );
}

interface ButtonLinkProps extends LinkProps {
  variant?: Variant;
  size?: Size;
  full?: boolean;
}

export function ButtonLink({ variant, size, full, className = "", ...rest }: ButtonLinkProps) {
  return <Link className={`${buttonClass({ variant, size, full })} ${className}`} {...rest} />;
}