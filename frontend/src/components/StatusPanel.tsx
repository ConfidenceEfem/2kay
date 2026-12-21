import type { ReactNode } from "react";

interface StatusPanelProps {
  icon: ReactNode;
  tone?: "good" | "bad" | "wait";
  title: string;
  children?: ReactNode; // the text under the title
  actions?: ReactNode;
}

const TONES = { good: "bg-pay text-bottle", wait: "bg-marigold text-bottle", bad: "bg-coral text-white" };

// A single centred message with an icon and one or two actions: success, waiting, failed, or "do this first"
export default function StatusPanel({ icon, tone = "good", title, children, actions }: StatusPanelProps) {
  return (
    <section className="mx-auto max-w-lg px-5 pb-10 pt-8 text-center sm:px-6 sm:pt-14">
      <div className={`mx-auto grid size-20 place-items-center rounded-full ${TONES[tone]}`} aria-hidden="true">{icon}</div>
      <h1 className="mt-6 text-[2.2rem] font-extrabold leading-[1.05] tracking-tight sm:text-5xl">{title}</h1>
      {children && <p className="mt-4 text-lg text-bottle-soft">{children}</p>}
      {actions && <div className="mt-8 flex flex-col gap-3">{actions}</div>}
    </section>
  );
}