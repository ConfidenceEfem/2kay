import type { ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import Ticket from "../components/Ticket";

interface AuthShellProps {
  mode: "login" | "signup";
  title: string;
  subtitle: string;
  children: ReactNode;
}

export default function AuthShell({ mode, title, subtitle, children }: AuthShellProps) {
  const { state } = useLocation();
  const tab = (active: boolean) => `flex h-11 flex-1 items-center justify-center rounded-full px-5 text-[0.95rem] font-bold transition-colors ${active ? "bg-bottle text-white" : "text-bottle hover:bg-mint"}`;
  return (
    <section className="mx-auto grid max-w-[85rem] grid-cols-[minmax(0,1fr)] gap-10 px-5 pb-6 pt-4 sm:px-10 lg:grid-cols-2 lg:items-center lg:pt-10">
      <div className="mx-auto w-full max-w-md">
        <div className="mb-8 flex gap-1 rounded-full border-2 border-line bg-white p-1" role="tablist" aria-label="Log in or create an account">
          <Link to="/login" state={state} role="tab" aria-selected={mode === "login"} className={tab(mode === "login")}>Log in</Link>
          <Link to="/signup" state={state} role="tab" aria-selected={mode === "signup"} className={tab(mode === "signup")}>Create account</Link>
        </div>
        <h1 className="text-[2.2rem] font-extrabold leading-[1.05] tracking-tight sm:text-5xl">{title}</h1>
        <p className="mt-3 text-lg text-bottle-soft">{subtitle}</p>
        <div className="mt-8">{children}</div>
      </div>
      <div className="hidden rounded-[2rem] bg-pay p-10 lg:block">
        <Ticket payCode="NGN" payAmount="₦5,000" handle="ada_codes" platform="TIKTOK" naira={5000} message="Happy birthday!" from="Tolu" />
        <p className="mt-8 text-center text-lg font-bold">Claim the gift. Cash it out to your bank.</p>
      </div>
    </section>
  );
}