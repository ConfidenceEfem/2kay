import { useEffect, useState } from "react";
import { ButtonLink } from "../components/Button";
import PageHeading from "../components/PageHeading";
import PlatformIcon from "../components/PlatformIcon";
import type { Platform } from "../components/PlatformIcon";
import { apiFetch, ApiError } from "../lib/api";
import { formatNaira } from "../lib/money";

interface Recipient { platform: Platform; username: string }
interface SentGift { id: string; tokens: number; amountKobo: number; status: string; message: string | null; createdAt: string; recipient: Recipient }
interface ReceivedGift { id: string; tokens: number; amountKobo: number; message: string | null; from: string | null; fundedAt: string | null; recipient: Recipient }

const STATUS: Record<string, { label: string; tone: string }> = {
  FUNDED: { label: "Delivered", tone: "bg-mint text-bottle" },
  PENDING: { label: "Awaiting payment", tone: "bg-[#fff1c2] text-[#6b4e00]" },
  FAILED: { label: "Failed", tone: "bg-[#fbd9d3] text-[#8a1f10]" },
  REFUND_DUE: { label: "Being refunded", tone: "bg-[#fff1c2] text-[#6b4e00]" },
  REFUNDED: { label: "Refunded", tone: "bg-mist text-bottle" },
};

const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" }) : "");

export default function History() {
  const [tab, setTab] = useState<"received" | "sent">("received");
  const [sent, setSent] = useState<SentGift[] | null>(null);
  const [received, setReceived] = useState<ReceivedGift[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fail = (err: unknown) => setError(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
    apiFetch("/gifts/received").then((d) => setReceived(d.gifts)).catch(fail);
    apiFetch("/gifts/sent").then((d) => setSent(d.gifts)).catch(fail);
  }, []);

  const list = tab === "received" ? received : sent;
  const receivedTotal = received?.reduce((n, g) => n + g.amountKobo, 0) ?? 0;
  const sentTotal = sent?.filter((g) => g.status === "FUNDED").reduce((n, g) => n + g.amountKobo, 0) ?? 0;
  const row = "flex items-center gap-4 rounded-[1.25rem] bg-mist px-4 py-3.5 sm:px-5 sm:py-4";

  return (
    <section className="mx-auto max-w-[70rem] px-5 pb-6 pt-4 sm:px-10">
      <PageHeading title="Gift history">Every gift you have received or sent, in one place.</PageHeading>

      <div className="mt-8 grid grid-cols-2 gap-4 sm:gap-5">
        <div className="rounded-[1.5rem] bg-white p-5 sm:p-6"><p className="text-[0.95rem] text-bottle-soft">Received</p><p className="mt-1 font-display text-xl font-extrabold tracking-tight sm:text-3xl">{received ? formatNaira(receivedTotal / 100) : "₦-"}</p></div>
        <div className="rounded-[1.5rem] bg-white p-5 sm:p-6"><p className="text-[0.95rem] text-bottle-soft">Sent</p><p className="mt-1 font-display text-xl font-extrabold tracking-tight sm:text-3xl">{sent ? formatNaira(sentTotal / 100) : "₦-"}</p></div>
      </div>

      <div className="mt-5 rounded-[1.75rem] bg-white p-4 sm:p-7">
        <div className="inline-flex gap-1 rounded-full border-2 border-line p-1" role="tablist">
          {(["received", "sent"] as const).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`h-11 rounded-full px-6 text-base font-bold transition-colors ${tab === t ? "bg-bottle text-white" : "hover:bg-mint"}`}>
              {t === "received" ? "Received" : "Sent"}
            </button>
          ))}
        </div>

        {error && <p className="mt-6 font-semibold text-coral" role="alert">{error}</p>}
        {!error && !list && <div className="mt-6 h-24 animate-pulse rounded-2xl bg-mist" aria-label="Loading" />}

        {list && list.length === 0 && (
          <div className="mt-6 rounded-2xl bg-mist p-8 text-center">
            <p className="text-lg font-bold">{tab === "received" ? "No gifts received yet" : "You haven't sent a gift yet"}</p>
            <p className="mt-1 text-bottle-soft">{tab === "received" ? "Gifts sent to a handle you've claimed show up here." : "Gifts you send while logged in show up here."}</p>
            <ButtonLink to={tab === "received" ? "/claim" : "/send"} className="mt-6">{tab === "received" ? "Claim a handle" : "Send a gift"}</ButtonLink>
          </div>
        )}

        {list && list.length > 0 && (
          <ul className="mt-6 space-y-3">
            {tab === "received"
              ? (received ?? []).map((g) => (
                  <li key={g.id} className={row}>
                    <span className="grid size-11 shrink-0 place-items-center rounded-full bg-mint font-extrabold">{(g.from ?? "A").charAt(0).toUpperCase()}</span>
                    <span className="min-w-0 flex-1 leading-tight">
                      <strong className="block truncate">{g.from ?? "Anonymous"}</strong>
                      <span className="text-sm text-bottle-soft">To @{g.recipient.username} · {date(g.fundedAt)}</span>
                      {g.message && <span className="mt-1 block truncate text-sm italic text-bottle-soft">“{g.message}”</span>}
                    </span>
                    <strong className="font-display tracking-tight">{formatNaira(g.amountKobo / 100)}</strong>
                  </li>
                ))
              : (sent ?? []).map((g) => {
                  const s = STATUS[g.status] ?? { label: g.status, tone: "bg-mint text-bottle" };
                  return (
                    <li key={g.id} className={row}>
                      <span className="grid size-11 shrink-0 place-items-center rounded-full bg-mint"><PlatformIcon platform={g.recipient.platform} size={18} /></span>
                      <span className="min-w-0 flex-1 leading-tight">
                        <strong className="block truncate">@{g.recipient.username}</strong>
                        <span className="text-sm text-bottle-soft">{date(g.createdAt)}</span>
                      </span>
                      <span className="text-right">
                        <strong className="block font-display tracking-tight">{formatNaira(g.amountKobo / 100)}</strong>
                        <span className={`mt-1 inline-block rounded-full px-2.5 py-0.5 text-xs font-bold ${s.tone}`}>{s.label}</span>
                      </span>
                    </li>
                  );
                })}
          </ul>
        )}
      </div>
    </section>
  );
}