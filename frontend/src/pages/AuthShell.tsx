import type { ReactNode } from "react";
import Ticket from "../components/Ticket";

export default function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <section className="mx-auto grid max-w-6xl gap-10 px-6 pb-8 pt-10 lg:grid-cols-2 lg:items-center lg:pt-16">
      <div className="mx-auto w-full max-w-md">
        <h1 className="font-display text-3xl font-bold tracking-tight">{title}</h1>
        <p className="mt-3 text-bottle-soft">{subtitle}</p>
        <div className="mt-8">{children}</div>
      </div>
      <div className="hidden rounded-[2.5rem] bg-pay p-10 lg:block">
        <Ticket payCode="GBP" payAmount="£2.50" handle="ada_codes" platform="X" naira={5000} message="Happy birthday!" from="Tolu" />
        <p className="mt-8 text-center font-semibold text-bottle">Pay in your currency. They get naira.</p>
      </div>
    </section>
  );
}