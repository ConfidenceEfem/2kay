import { useEffect, useState } from "react";
import { BadgeCheck, Landmark, ShieldCheck } from "lucide-react";
import { ButtonLink } from "../components/Button";
import Ticket from "../components/Ticket";

const CYCLE = [
  { code: "USD", amount: "$3.25" },
  { code: "GBP", amount: "£2.50" },
  { code: "EUR", amount: "€2.95" },
  { code: "GHS", amount: "GH₵ 43.80" },
  { code: "KES", amount: "KSh 420" },
];

const STEPS = [
  { title: "You send", body: "Pick a Telegram, X or TikTok handle, choose how many tokens, and pay in your own currency. One token is ₦100." },
  { title: "They claim it", body: "The person logs in with that platform to prove the handle is theirs. Until then the gift waits safely." },
  { title: "They cash out", body: "After a quick identity check they withdraw to a Nigerian bank, or to mobile money in Ghana or Kenya." },
];

const TRUST = [
  { icon: BadgeCheck, title: "Handles are verified", body: "Only the real owner can claim a gift, because they sign in with the platform itself." },
  { icon: ShieldCheck, title: "Names have to match", body: "Withdrawals go only to an account whose name matches the person's verified identity." },
  { icon: Landmark, title: "Payments run on Kora", body: "Card payments and payouts are handled by Kora. 2kay never sees your card details." },
];

export default function Home() {
  const [i, setI] = useState(0);
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) return;
    const t = window.setInterval(() => setI((n) => (n + 1) % CYCLE.length), 2600);
    return () => window.clearInterval(t);
  }, []);
  const c = CYCLE[i];

  return (
    <>
      <section className="px-3 pt-4 sm:px-6">
    <div className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)] gap-12 rounded-[2.5rem] bg-pay px-5 py-12 sm:px-12 sm:py-14 lg:grid-cols-[1.05fr_1fr] lg:items-center lg:py-20">
          <div className="min-w-0">
            <h1 className="font-display text-[2.4rem] font-extrabold leading-[1.05] tracking-tight sm:text-5xl lg:text-[3.4rem]">
              Gift anyone online. Pay in your currency.
            </h1>
            <p className="mt-6 max-w-md text-lg text-bottle/85">
              Send a gift to a Telegram, X or TikTok handle. They receive naira and can cash out to their bank or mobile money.
            </p>
                        <div className="mt-9 flex flex-col gap-4 sm:flex-row">
              <ButtonLink to="/send" variant="dark" size="lg" className="w-full sm:w-auto">Send a gift</ButtonLink>
              <ButtonLink to="/claim" variant="outline" size="lg" className="w-full sm:w-auto">Claim a gift</ButtonLink>
            </div>
          </div>
          <div className="animate-ticket-in min-w-0">
            <div className="animate-float">
              <Ticket payCode={c.code} payAmount={c.amount} handle="ada_codes" platform="TELEGRAM" naira={5000} message="Thanks for the help!" from="Tolu" />
            </div>
            <p className="mt-6 text-center text-sm font-medium text-bottle/80">Example: a ₦5,000 gift. Live rates show at checkout.</p>
          </div>
        </div>
      </section>

      <section className="mx-auto mt-24 max-w-6xl px-6">
        <h2 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">How a gift travels</h2>
        <ol className="mt-12 max-w-2xl">
          {STEPS.map((s, n) => (
            <li key={s.title} className="relative flex gap-6 pb-12 last:pb-0">
              {n < STEPS.length - 1 && <span className="absolute left-[1.35rem] top-12 bottom-0 w-0.5 bg-pay/50" aria-hidden="true" />}
              <span className="relative grid size-11 shrink-0 place-items-center rounded-full bg-pay font-display text-lg font-bold">{n + 1}</span>
              <div>
                <h3 className="font-display text-xl font-bold">{s.title}</h3>
                <p className="mt-2 text-bottle-soft">{s.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className="mx-auto mt-24 max-w-6xl px-6">
        <div className="rounded-[2.5rem] bg-mint px-6 py-12 sm:px-12">
          <h2 className="font-display text-3xl font-bold tracking-tight">Built so the money reaches the right person</h2>
          <div className="mt-10 grid gap-10 md:grid-cols-3">
            {TRUST.map(({ icon: Icon, title, body }) => (
              <div key={title}>
                <Icon className="text-pay-deep" size={30} strokeWidth={2} aria-hidden="true" />
                <h3 className="mt-4 font-display text-lg font-bold">{title}</h3>
                <p className="mt-2 text-bottle-soft">{body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto mt-24 max-w-3xl px-6 text-center">
        <h2 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">Who are you gifting today?</h2>
        <p className="mt-4 text-bottle-soft">No account needed to send. Just a handle and an email for your receipt.</p>
        <ButtonLink to="/send" size="lg" className="mt-8">Send a gift</ButtonLink>
      </section>
    </>
  );
}