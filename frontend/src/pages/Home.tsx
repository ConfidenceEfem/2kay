import { useEffect, useState } from "react";
import { Check, Minus, Plus } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { ButtonLink } from "../components/Button";
import Ticket from "../components/Ticket";


// The safety section and two FAQ answers describe limits, expiry and review that are not built yet.
// Keep this false until they are, so the page never promises what the app cannot do.
const SAFETY_CLAIMS_LIVE = false;

// Real public posts that ask for this. Add them with permission or credit; the section stays hidden until there is at least one.
interface Post {
  image: string;
  alt: string;
  platform: "X" | "TikTok" | "Telegram";
  by: string;
  url: string;
}
const POSTS: Post[] = [];

const wrap = "mx-auto w-full max-w-[85rem] px-5 sm:px-10";
const h2 = "text-[2.1rem] font-extrabold leading-[1.05] tracking-tight sm:text-5xl";
const card = "rounded-[1.75rem] bg-white p-6 sm:p-7";


const CYCLE = [
  { code: "USD", amount: "$3.25" },
  { code: "GBP", amount: "£2.50" },
  { code: "EUR", amount: "€2.95" },
  { code: "GHS", amount: "GH₵ 43.80" },
  { code: "KES", amount: "KSh 420" },
];


const FAQS = [
  { cat: "Sending", q: "Do I need an account to send a gift?", a: "No. Pay as a guest by card. You will get a receipt by email." },
  { cat: "Sending", q: "What if the person never claims it?", a: "Unclaimed gifts expire and go back to whoever sent them, to the card they paid with.", live: false },
  { cat: "Sending", q: "Which currencies can I pay in?", a: "Naira today. Dollars, pounds, euros, cedis and shillings are built and switch on as soon as our payment partner enables them for us." },
  { cat: "Cashing out", q: "How does someone cash out?", a: "They log in with the handle, verify once with their BVN, set a 4-digit PIN and withdraw to a bank account in their own name. Mobile money payouts in Ghana and Kenya show the exchange rate before you confirm." },
  { cat: "Safety", q: "How do you stop gifts being used for money laundering?", a: "Limits that add up over time, a block on sending to yourself, one verified identity per account, review of unusual activity, and records kept for five years.", live: false },
  { cat: "Sending", q: "What does it cost?", a: "The sender sees the exact total before paying. A withdrawal shows its fee before you confirm it." },
];
const CHIPS = ["All", "Sending", "Cashing out", "Safety"];

const LIMITS = [
  ["Guest sender", "₦20,000 per gift"],
  ["Verified sender", "Higher limits"],
  ["Cash out with BVN", "₦50,000 a day"],
  ["NIN and selfie", "₦500,000 a day"],
  ["Manual review", "Case by case"],
];

const SAFETY = [
  ["Identity before cash-out", "Nobody withdraws without verifying with their BVN or NIN. The bank account name has to match."],
  ["Limits that add up", "Caps count everything a person sends over a day and a month, so fifty small gifts hit the same limit as one big one."],
  ["No sending to yourself", "One verified identity, one account. Gifts between accounts of the same person are blocked."],
  ["A PIN on every withdrawal", "Five wrong tries lock withdrawals for 15 minutes."],
  ["A person reviews the unusual", "Large, rapid or odd activity is held and checked. Records are kept for five years."],
];

// function TicketCard({ handle, platform, amount, note, from }: { handle: string; platform: string; amount: string; note?: string; from: string }) {
//   return (
//     <div className="rounded-3xl bg-white p-6 shadow-[0_28px_36px_-24px_rgb(7_42_35/0.55)]">
//       <div className="flex items-center justify-between gap-3">
//         <span className="font-bold">{handle}</span>
//         <span className="rounded-full bg-mint px-3 py-0.5 text-xs font-bold">{platform}</span>
//       </div>
//       <p className="mt-4 font-display text-4xl font-extrabold tracking-tight">{amount}</p>
//       {note && <p className="mt-3 border-t-2 border-dotted border-line pt-3 italic text-bottle-soft">“{note}”</p>}
//       <div className="mt-4 flex items-center justify-between gap-3 text-sm">
//         <span className="text-bottle-soft">From {from}</span>
//         <span className="inline-flex items-center gap-1.5 font-semibold"><span className="size-2 rounded-full bg-marigold" />Waiting to be claimed</span>
//       </div>
//     </div>
//   );
// }

function Hero() {

    const [i, setI] = useState(0);
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) return;
    const t = window.setInterval(() => setI((n) => (n + 1) % CYCLE.length), 2600);
    return () => window.clearInterval(t);
  }, []);
  const c = CYCLE[i];
  return (
    // <section className="px-3 pb-6 pt-2 sm:px-6">
    //   <div className="mx-auto grid max-w-[85rem] grid-cols-[minmax(0,1fr)] gap-12 rounded-[2.5rem] bg-pay px-5 py-12 sm:rounded-[2rem] sm:px-14 sm:py-16 lg:grid-cols-[1.05fr_1fr] lg:items-center lg:py-20">
    //     <div className="min-w-0">
    //       <h1 className="text-[2.6rem] font-extrabold leading-[1.02] tracking-tight sm:text-6xl lg:text-[4.2rem]">Pay a handle, not an account number.</h1>
    //       <p className="mt-6 max-w-xl text-lg text-bottle/85 sm:text-xl">Send money to anyone on TikTok, X or Telegram. They claim it by logging in, verify once, and withdraw to their own bank account.</p>
    //       <div className="mt-9 flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-7">
    //         <ButtonLink to="/send" size="lg" className="w-full sm:w-auto">Send a gift</ButtonLink>
    //         <a href="#how" className="text-center font-bold underline decoration-bottle decoration-[3px] underline-offset-[6px]">See how it works</a>
    //       </div>
    //       <p className="mt-6 text-bottle/80">Pay by card. No account needed to send.</p>
    //     </div>
    //     <div className="flex min-w-0 flex-col gap-4">
    //       <div className="flex items-center gap-3 rounded-2xl bg-night p-4 text-white sm:w-[22rem] sm:self-end">
    //         <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-pay font-display font-extrabold text-bottle">2</span>
    //         <span className="leading-snug"><strong>You received a gift.</strong><br /><span className="text-white/75">Tunde sent ₦5,000 to @ada_codes.</span></span>
    //       </div>
    //       <div className="sm:mx-6"><TicketCard handle="@ada_codes" platform="TikTok" amount="₦5,000" note="For the live yesterday. The jollof tutorial saved my dinner." from="Tunde" /></div>
    //       <div className="rounded-2xl bg-white p-4 shadow-[0_20px_30px_-22px_rgb(7_42_35/0.5)] sm:w-[24rem]">
    //         <div className="flex justify-between gap-3 font-semibold"><span>Withdraw to bank •••• 4821</span><span>₦5,000</span></div>
    //         <p className="mt-2 flex items-center gap-2 text-sm font-semibold"><span className="grid size-5 place-items-center rounded-full bg-pay"><Check size={13} aria-hidden="true" /></span>Account name matches your verified identity</p>
    //       </div>
    //       <p className="text-center text-sm font-medium text-bottle/75">Example only. Names and amounts are illustrative.</p>
    //     </div>
    //   </div>
    // </section>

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
  );
}

function Problem() {
  const items = [
    { t: "Your bank details, in a stranger’s inbox", p: "Your name, your bank and your number, sent to someone you have never met.", mock: (
      <div className="space-y-2 text-sm"><p className="max-w-[80%] rounded-2xl bg-mist p-3"><strong>tunde_o</strong><br />how do i send you something for this</p><p className="ml-auto max-w-[80%] rounded-2xl bg-mint p-3"><strong>ada_codes</strong><br />DM me, i’ll send my account number</p></div>) },
    { t: "A fan abroad, a bank at home", p: "Nobody wants to explain transfer codes in a comment section. Most fans just give up.", mock: (
      <div className="space-y-2 text-sm"><p className="flex justify-between rounded-2xl bg-mist p-3"><span className="text-bottle-soft">Your card</span><strong>£10.00</strong></p><p className="flex justify-between rounded-2xl bg-mist p-3"><span className="text-bottle-soft">Their account</span><strong>₦ only</strong></p></div>) },
    { t: "A fundraiser nobody can check", p: "Supporters can’t see the total, so nobody knows whether the money adds up.", mock: (
      <div className="space-y-2 text-sm"><p className="rounded-2xl bg-mist p-3"><span className="text-bottle-soft">Pinned post</span><br />Please send to this account for my school fees.</p><p className="rounded-2xl bg-coral/10 p-3 font-semibold text-coral">Total raised: nobody can tell.</p></div>) },
  ];
  return (
    <section className="bg-white py-20 sm:py-28">
      <div className={wrap}>
        <h2 className={`${h2} max-w-3xl`}>Every payment online still starts with an awkward DM.</h2>
        <p className="mt-5 max-w-2xl text-lg text-bottle-soft">Someone loves what you make. They ask how to send something. This is where it usually goes wrong.</p>
        <div className="mt-12 grid gap-5 md:grid-cols-3">
          {items.map((i) => (
            <div key={i.t} className="rounded-[1.75rem] bg-mist p-6">
              <div className="min-h-40 rounded-2xl bg-white p-4">{i.mock}</div>
              <h3 className="mt-6 text-xl font-extrabold leading-tight">{i.t}</h3>
              <p className="mt-2 text-bottle-soft">{i.p}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function How() {
  const steps = [
    { n: 1, t: "Send", p: "Type the handle and pick an amount. Pay by card. You don’t need an account.", mock: (
      <div className="space-y-3 text-sm"><p className="flex justify-between"><span className="text-bottle-soft">To</span><strong>@ada_codes</strong></p><div className="flex gap-2">{["TikTok", "X", "Telegram"].map((p, k) => <span key={p} className={`rounded-full px-3 py-1 font-semibold ${k === 0 ? "bg-bottle text-white" : "bg-mist"}`}>{p}</span>)}</div><p className="flex justify-between"><span className="text-bottle-soft">Amount</span><strong>50 tokens = ₦5,000</strong></p></div>) },
    { n: 2, t: "Claim", p: "The gift waits on the handle. Only the person who can log in to it can claim it.", mock: (
      <div className="space-y-3 text-sm"><div className="rounded-2xl bg-night p-4 text-white"><p className="text-white/75">Gift waiting for @ada_codes</p><p className="mt-1 font-display text-2xl font-extrabold">₦5,000</p></div><p className="rounded-full bg-pay px-4 py-2 text-center font-bold">Log in with TikTok to claim</p></div>) },
    { n: 3, t: "Cash out", p: "Verify once with your BVN, set a PIN and withdraw to a bank account in your own name.", mock: (
      <div className="space-y-3 text-sm"><p className="flex justify-between"><span className="text-bottle-soft">Bank account name</span><strong>ADA OKAFOR</strong></p><p className="flex items-center gap-2 rounded-2xl bg-mint p-3 font-semibold"><Check size={16} aria-hidden="true" />Matches your verified identity</p><p className="flex justify-between"><span className="text-bottle-soft">PIN</span><span className="tracking-widest">••••</span></p></div>) },
  ];
  return (
    <section id="how" className="bg-mist py-20 sm:py-28">
      <div className={wrap}>
        <h2 className={`${h2} max-w-3xl`}>Three steps, and no account number.</h2>
        <div className="mt-12 grid gap-5 md:grid-cols-3">
          {steps.map((s) => (
            <div key={s.n} className={card}>
              <div className="min-h-40 rounded-2xl bg-mist p-4">{s.mock}</div>
              <h3 className="mt-6 flex items-center gap-3 text-2xl font-extrabold"><span className="grid size-9 place-items-center rounded-full bg-pay text-base">{s.n}</span>{s.t}</h3>
              <p className="mt-3 text-bottle-soft">{s.p}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function Voices() {
  if (POSTS.length === 0) return null;
  return (
    <section className="bg-white py-20 sm:py-28">
      <div className={wrap}>
        <h2 className={`${h2} max-w-3xl`}>People are already asking for this.</h2>
        <p className="mt-5 max-w-2xl text-lg text-bottle-soft">Public posts from people who wanted to send money to a creator and couldn’t.</p>
        <div className="mt-12 grid gap-5 md:grid-cols-3">
          {POSTS.map((p) => (
            <figure key={p.url} className="overflow-hidden rounded-[1.75rem] bg-mist">
              <img src={p.image} alt={p.alt} className="w-full" loading="lazy" />
              <figcaption className="flex items-center justify-between gap-3 p-4 text-sm"><a href={p.url} target="_blank" rel="noreferrer" className="font-semibold underline decoration-pay decoration-2 underline-offset-4">{p.by}</a><span className="rounded-full bg-white px-3 py-0.5 font-bold">{p.platform}</span></figcaption>
            </figure>
          ))}
        </div>
      </div>
    </section>
  );
}

function Creators() {
  const link = `${window.location.origin}/to/tiktok/ada_codes`;
  return (
    <section className="bg-white py-20 sm:py-28">
      <div className={`${wrap} grid items-center gap-12 lg:grid-cols-2`}>
        <div>
          <h2 className={h2}>Put a QR code on your live.</h2>
          <p className="mt-5 max-w-xl text-lg text-bottle-soft">Every handle gets a link and a QR code. Show it full screen during a TikTok live, or pin the link on X. Supporters scan, pay and the gift lands on your handle.</p>
          <ul className="mt-8 space-y-3 font-semibold">
            {["Works for TikTok, X and Telegram handles", "Supporters don’t need an account", "Save the QR as an image for your thumbnail"].map((t) => (
              <li key={t} className="flex items-center gap-3"><span className="grid size-6 shrink-0 place-items-center rounded-full bg-pay"><Check size={14} aria-hidden="true" /></span>{t}</li>
            ))}
          </ul>
          <ButtonLink to="/share" size="lg" className="mt-9">Get your gift link</ButtonLink>
        </div>
        <div className="mx-auto w-full max-w-md rounded-[2rem] bg-mint p-6 text-center sm:p-8">
          <div className="mx-auto inline-block rounded-3xl bg-white p-5">
            <QRCodeSVG value={link} size={220} level="M" fgColor="#0b3d33" bgColor="#ffffff" marginSize={0} className="h-auto w-full max-w-[220px]" />
          </div>
          <p className="mt-5 text-lg font-bold">Gift @ada_codes</p>
          <p className="mt-1 break-all text-sm text-bottle-soft">{link}</p>
          <p className="mt-3 text-sm text-bottle-soft">Example. Yours uses your own handle.</p>
        </div>
      </div>
    </section>
  );
}

function Fundraisers() {
  return (
    <section className="bg-mist py-20 sm:py-28">
      <div className={`${wrap} grid items-center gap-12 lg:grid-cols-2`}>
        <div className="mx-auto w-full max-w-md rounded-[2rem] bg-white p-7 shadow-[0_28px_36px_-26px_rgb(7_42_35/0.45)]">
          <p className="text-sm text-bottle-soft">Fundraiser by @ada_codes (example)</p>
          <p className="mt-1 text-2xl font-extrabold">My school fees</p>
          <p className="mt-5 flex items-baseline justify-between"><strong className="font-display text-2xl font-extrabold tracking-tight">₦184,000</strong><span className="text-bottle-soft">of ₦300,000</span></p>
          <div className="mt-3 h-3 overflow-hidden rounded-full bg-line"><div className="h-full w-[61%] rounded-full bg-pay" /></div>
          <p className="mt-3 flex justify-between text-sm text-bottle-soft"><span>23 supporters</span><span>Ends 14 January</span></p>
          <p className="mt-5 flex justify-between rounded-2xl bg-mist p-3 text-sm"><span>Tunde</span><strong>₦10,000</strong></p>
          <p className="mt-2 flex justify-between rounded-2xl bg-mist p-3 text-sm"><span>Anonymous</span><strong>₦5,000</strong></p>
        </div>
        <div>
          <h2 className={h2}>A fundraiser with the receipt built in.</h2>
          <p className="mt-5 max-w-xl text-lg text-bottle-soft">Supporters see the real total as it grows. The money is released when the fundraiser ends, so the number on the page is always the number in the pot.</p>
          <ButtonLink to="/fundraisers/new" variant="outline" size="lg" className="mt-9">Start a fundraiser</ButtonLink>
        </div>
      </div>
    </section>
  );
}

function Safety() {
  if (!SAFETY_CLAIMS_LIVE) return null;
  return (
    <section className="bg-night py-20 text-white sm:py-28">
      <div className={wrap}>
        <h2 className={`${h2} max-w-3xl`}>Built so a gift can’t be used to hide money.</h2>
        <div className="mt-12 grid gap-10 lg:grid-cols-[1.2fr_1fr]">
          <div className="space-y-6">
            {SAFETY.map(([t, p]) => (
              <div key={t} className="border-b border-rule pb-6 last:border-0"><h3 className="text-xl font-extrabold">{t}</h3><p className="mt-2 text-white/75">{p}</p></div>
            ))}
          </div>
          <div className="self-start rounded-[1.75rem] bg-bottle p-7">
            <p className="font-bold">How limits grow with verification</p>
            <div className="mt-5 space-y-2">
              {LIMITS.map(([a, b]) => (
                <p key={a} className="flex justify-between gap-3 rounded-xl bg-night/60 px-4 py-3"><span className="font-semibold">{a}</span><span className="text-white/75">{b}</span></p>
              ))}
            </div>
            <p className="mt-4 text-sm text-white/60">Starting limits. They may change as we learn.</p>
          </div>
        </div>
      </div>
    </section>
  );
}

function Faq() {
  const [cat, setCat] = useState("All");
  const [open, setOpen] = useState(0);
  const faqs = FAQS.filter((f) => (SAFETY_CLAIMS_LIVE || f.live !== false) && (cat === "All" || f.cat === cat));
  const chips = CHIPS.filter((c) => c !== "Safety" || SAFETY_CLAIMS_LIVE);
  return (
    <section id="faq" className="bg-white py-20 sm:py-28">
      <div className={wrap}>
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2 className={h2}>Questions, answered.</h2>
            <p className="mt-4 text-lg text-bottle-soft">What people ask before their first gift, and before their first cash-out.</p>
          </div>
          <div role="group" aria-label="Question topics" className="flex flex-wrap gap-2">
            {chips.map((c) => (
              <button key={c} type="button" aria-pressed={cat === c} onClick={() => { setCat(c); setOpen(0); }} className={`h-11 rounded-full border-2 px-5 font-bold transition-colors ${cat === c ? "border-bottle bg-bottle text-white" : "border-line hover:border-bottle"}`}>{c}</button>
            ))}
          </div>
        </div>
        <div className="mt-10 grid gap-6 lg:grid-cols-[1.6fr_1fr] lg:items-start">
          <div className="space-y-3">
            {faqs.map((f, k) => {
              const isOpen = open === k;
              return (
                <div key={f.q} className="overflow-hidden rounded-3xl bg-mist">
                  <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? -1 : k)} className="flex w-full items-center justify-between gap-4 p-5 text-left text-lg font-bold sm:px-7 sm:py-6">
                    <span>{f.q}</span>
                    <span aria-hidden="true" className={`grid size-9 shrink-0 place-items-center rounded-full ${isOpen ? "bg-pay" : "bg-white"}`}>{isOpen ? <Minus size={18} /> : <Plus size={18} />}</span>
                  </button>
                  {isOpen && <p className="px-5 pb-6 text-bottle-soft sm:px-7">{f.a}</p>}
                </div>
              );
            })}
          </div>
          <aside className="rounded-[1.75rem] bg-night p-7 text-white">
            <h3 className="text-2xl font-extrabold">Still have a question?</h3>
            <p className="mt-2 text-white/75">Write to us and a person will answer.</p>
            <a href="mailto:confidenceefem1@gmail.com" className="mt-6 inline-flex h-12 items-center rounded-full bg-pay px-6 font-bold text-bottle transition-colors hover:bg-pay-deep">Email us</a>
            <p className="mt-3 text-sm text-white/60">confidenceefem1@gmail.com</p>
          </aside>
        </div>
      </div>
    </section>
  );
}

function Closing() {
  const rows = [["A", "@ada_codes", "TikTok", "₦5,000"], ["T", "@tunde_o", "X", "₦2,000"], ["K", "@kemi_cooks", "Telegram", "₦10,000"]];
  return (
    <section className="px-3 pt-6 sm:px-6">
      <div className="mx-auto grid max-w-[85rem] gap-10 rounded-[2.5rem] bg-pay px-5 py-12 sm:rounded-[2rem] sm:px-14 sm:py-16 lg:grid-cols-[1.1fr_1fr] lg:items-center">
        <div>
          <h2 className="text-[2.4rem] font-extrabold leading-[1.02] tracking-tight sm:text-6xl">Your next gift is one handle away.</h2>
          <p className="mt-5 max-w-lg text-lg text-bottle/85">Send one in a minute, as a guest. Or claim your own handle and share a link with your people.</p>
          <div className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-7">
            <ButtonLink to="/send" size="lg">Send a gift</ButtonLink>
            <ButtonLink to="/share" variant="outline" size="lg">Get your gift link</ButtonLink>
          </div>
        </div>
        <div className="space-y-3 sm:pl-8">
          {rows.map(([i, h, p, a], k) => (
            <div key={h} className={`flex items-center gap-3 rounded-2xl bg-white p-4 shadow-[0_20px_30px_-22px_rgb(7_42_35/0.5)] ${k === 1 ? "sm:ml-8" : k === 2 ? "sm:ml-3" : ""}`}>
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-mint font-extrabold">{i}</span>
              <span className="min-w-0 flex-1 leading-snug"><strong className="block truncate">{h}</strong><span className="text-sm text-bottle-soft">{p} · gift received</span></span>
              <strong className="font-display tracking-tight">{a}</strong>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export default function Home() {
  return (
    <>
      <Hero />

      <Problem />
      <How />
      <Voices />
      <Creators />
      <Fundraisers />
      <Safety />
      <Faq />
      <Closing />
    </>
  );
}