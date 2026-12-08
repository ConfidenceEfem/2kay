import { useEffect, useState } from "react";
import { ButtonLink } from "../components/Button";
import PlatformIcon from "../components/PlatformIcon";
import type { Platform } from "../components/PlatformIcon";
import { apiFetch, ApiError } from "../lib/api";
import { formatNaira } from "../lib/money";

interface Recipient { platform: Platform; username: string }
interface SentGift { id: string; tokens: number; amountKobo: number; status: string; message: string | null; createdAt: string; recipient: Recipient }
interface ReceivedGift { id: string; tokens: number; amountKobo: number; message: string | null; from: string | null; fundedAt: string | null; recipient: Recipient }

const STATUS: Record<string, { label: string; tone: string }> = {
  FUNDED: { label: "Delivered", tone: "bg-pay-soft text-bottle" },
  PENDING: { label: "Awaiting payment", tone: "bg-marigold/40 text-bottle" },
  FAILED: { label: "Failed", tone: "bg-coral/10 text-coral" },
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

  return (
    <section className="mx-auto max-w-2xl px-6 pt-10">
      <h1 className="font-display text-3xl font-bold tracking-tight">Gift history</h1>

      <div className="mt-6 inline-flex rounded-full bg-mint p-1" role="tablist">
        {(["received", "sent"] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`rounded-full px-5 py-2 text-sm font-semibold transition ${tab === t ? "bg-pay" : "hover:bg-pay/30"}`}>
            {t === "received" ? "Received" : "Sent"}
          </button>
        ))}
      </div>

      {error && <p className="mt-6 font-medium text-coral" role="alert">{error}</p>}
      {!error && !list && <div className="mt-6 h-24 animate-pulse rounded-3xl bg-mint" aria-label="Loading" />}

      {list && list.length === 0 && (
        <div className="mt-6 rounded-3xl bg-mint p-8 text-center">
          <p className="font-semibold">{tab === "received" ? "No gifts received yet" : "You haven't sent a gift yet"}</p>
          <p className="mt-1 text-bottle-soft">{tab === "received" ? "Gifts sent to a handle you've claimed show up here." : "Gifts you send while logged in show up here."}</p>
          <ButtonLink to={tab === "received" ? "/claim" : "/send"} className="mt-6">{tab === "received" ? "Claim a handle" : "Send a gift"}</ButtonLink>
        </div>
      )}

      {list && list.length > 0 && (
        <ul className="mt-6 space-y-3">
          {tab === "received"
            ? (received ?? []).map((g) => (
                <li key={g.id} className="rounded-3xl border-2 border-bottle/10 bg-white px-5 py-4">
                  <div className="flex items-center justify-between gap-4">
                    <span className="flex items-center gap-2 font-semibold"><PlatformIcon platform={g.recipient.platform} size={16} />@{g.recipient.username}</span>
                    <span className="font-display text-lg font-bold">{formatNaira(g.amountKobo / 100)}</span>
                  </div>
                  <p className="mt-1 text-sm text-bottle-soft">From {g.from ?? "someone anonymous"} on {date(g.fundedAt)}</p>
                  {g.message && <p className="mt-3 border-t-2 border-dotted border-bottle/15 pt-3 italic text-bottle-soft">“{g.message}”</p>}
                </li>
              ))
            : (sent ?? []).map((g) => {
                const s = STATUS[g.status] ?? { label: g.status, tone: "bg-mint text-bottle" };
                return (
                  <li key={g.id} className="flex items-center justify-between gap-4 rounded-3xl border-2 border-bottle/10 bg-white px-5 py-4">
                    <span className="min-w-0">
                      <span className="flex items-center gap-2 font-semibold"><PlatformIcon platform={g.recipient.platform} size={16} /><span className="truncate">@{g.recipient.username}</span></span>
                      <span className="mt-1 block text-sm text-bottle-soft">{formatNaira(g.amountKobo / 100)} on {date(g.createdAt)}</span>
                    </span>
                    <span className={`shrink-0 rounded-full px-3 py-1 text-sm font-semibold ${s.tone}`}>{s.label}</span>
                  </li>
                );
              })}
        </ul>
      )}
    </section>
  );
}