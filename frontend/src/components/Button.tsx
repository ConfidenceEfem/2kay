import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Link } from "react-router-dom";
import type { LinkProps } from "react-router-dom";

// primary: the main action on a page (dark pill). accent: the main action on a dark panel (green pill).
// outline: the second action. ghost: a quiet link. danger: something that cannot be undone.
// "dark" is kept as another name for "primary" so older pages still build.
type Variant = "primary" | "dark" | "accent" | "outline" | "ghost" | "danger";
type Size = "sm" | "md" | "lg";

const VARIANTS: Record<Variant, string> = {
  primary: "bg-bottle text-white hover:bg-night",
  dark: "bg-bottle text-white hover:bg-night",
  accent: "bg-pay text-bottle hover:bg-pay-deep",
  outline: "border-2 border-bottle text-bottle hover:bg-bottle hover:text-white",
  ghost: "rounded-none px-0 text-bottle underline decoration-pay decoration-[3px] underline-offset-[6px] hover:decoration-bottle",
  danger: "border-2 border-coral text-coral hover:bg-coral hover:text-white",
};

const SIZES: Record<Size, string> = {
  sm: "h-11 px-5 text-[0.95rem]",
  md: "h-[3.25rem] px-7 text-base",
  lg: "h-14 px-8 text-[1.05rem]",
};

export function buttonClass({ variant = "primary", size = "md", full = false }: { variant?: Variant; size?: Size; full?: boolean } = {}) {
  const isGhost = variant === "ghost";
  return [
    "inline-flex items-center justify-center gap-2 rounded-full font-bold transition-colors duration-200",
    "disabled:pointer-events-none disabled:opacity-45",
    VARIANTS[variant],
    isGhost ? "h-auto" : SIZES[size],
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