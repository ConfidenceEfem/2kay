import { useCallback, useEffect, useState } from "react";
import Button from "../components/Button";
import PageHeading from "../components/PageHeading";
import PlatformIcon from "../components/PlatformIcon";
import type { Platform } from "../components/PlatformIcon";
import { apiFetch, ApiError, API_URL, TOKEN_KEY } from "../lib/api";
import { formatNaira } from "../lib/money";

type Status = "OPEN" | "CLEARED" | "ACTIONED";
type Tab = Status | "REFUNDS";

interface Refund { id: string; amountKobo: number; paymentCurrency: string; paymentAmount: number | null; senderEmail: string; fundedAt: string | null; koraReference: string; recipient: { platform: Platform; username: string } }

interface Flag {
  id: string;
  kind: string;
  detail: string;
  status: Status;
  note: string | null;
  createdAt: string;
  resolvedAt: string | null;
  identityId: string | null;
  subject: { type: string; amountKobo?: number; status?: string; at?: string | null; senderEmail?: string; senderName?: string | null; payoutCurrency?: string };
  handle: { platform: Platform; username: string; frozen: boolean; ownerEmail: string | null } | null;
}

const KINDS: Record<string, string> = {
  LARGE_GIFT: "Large gift",
  RAPID_REPEAT: "Many gifts in a day",
  SELF_GIFT: "Gift to own handle",
  LARGE_WITHDRAWAL: "Large withdrawal",
};

const TABS: { value: Tab; label: string }[] = [
  { value: "OPEN", label: "Open" },
  { value: "CLEARED", label: "Cleared" },
  { value: "ACTIONED", label: "Actioned" },
  { value: "REFUNDS", label: "Refunds due" },
];

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

// Records for audits: downloads a CSV of gifts or withdrawals for a date range
function ExportRecords() {
  const [from, setFrom] = useState(isoDay(new Date(Date.now() - 30 * 86_400_000)));
  const [to, setTo] = useState(isoDay(new Date()));
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const download = async (kind: "gifts" | "withdrawals") => {
    setBusy(kind);
    setMessage(null);
    try {
      let token: string | null = null;
      try { token = localStorage.getItem(TOKEN_KEY); } catch { /* storage blocked */ }
      const res = await fetch(`${API_URL}/admin/export/${kind}.csv?from=${from}&to=${to}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setMessage(data?.error?.issues?.[0] ?? data?.error?.message ?? "Could not download the file. Try again.");
        return;
      }
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = `2kay-${kind}-${from}-to-${to}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      setMessage("We couldn't reach the server. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  };

  const input = "h-12 rounded-2xl border-2 border-line bg-white px-4 text-base focus:border-bottle focus:outline-none";
  return (
    <div className="mt-10 rounded-[1.75rem] bg-white p-5 sm:p-7">
      <p className="text-lg font-extrabold">Download records</p>
      <p className="mt-1 text-bottle-soft">Every gift or withdrawal in a date range, as a spreadsheet file. Records are kept for five years. Account numbers show only the last four digits.</p>
      <div className="mt-4 flex flex-wrap items-end gap-4">
        <div><label htmlFor="exp-from" className="mb-2 block text-sm font-bold">From</label><input id="exp-from" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className={input} /></div>
        <div><label htmlFor="exp-to" className="mb-2 block text-sm font-bold">To</label><input id="exp-to" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className={input} /></div>
        <Button size="sm" variant="outline" loading={busy === "gifts"} disabled={busy !== null} onClick={() => download("gifts")}>Download gifts</Button>
        <Button size="sm" variant="outline" loading={busy === "withdrawals"} disabled={busy !== null} onClick={() => download("withdrawals")}>Download withdrawals</Button>
      </div>
      {message && <p className="mt-3 font-semibold text-coral" role="alert">{message}</p>}
    </div>
  );
}

const when = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("en-NG", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "";

export default function Admin() {
  const [tab, setTab] = useState<Tab>("OPEN");
  const [flags, setFlags] = useState<Flag[] | null>(null);
  const [refunds, setRefunds] = useState<Refund[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notStaff, setNotStaff] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [rowError, setRowError] = useState<Record<string, string>>({});

  const load = useCallback(async (status: Tab) => {
    setFlags(null);
    setRefunds(null);
    setError(null);
    try {
      if (status === "REFUNDS") {
        setRefunds((await apiFetch("/admin/refunds")).refunds);
        return;
      }
      const data = await apiFetch(`/admin/flags?status=${status}`);
      setFlags(data.flags);
    } catch (err) {
      if (err instanceof ApiError && err.code === "STAFF_ONLY") setNotStaff(true);
      else setError(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
    }
  }, []);

  useEffect(() => {
    void load(tab);
  }, [tab, load]);

  const run = async (flagId: string, action: () => Promise<unknown>) => {
    setBusy(flagId);
    setRowError((r) => ({ ...r, [flagId]: "" }));
    try {
      await action();
      await load(tab);
    } catch (err) {
      setRowError((r) => ({ ...r, [flagId]: err instanceof ApiError ? err.message : "Something went wrong. Try again." }));
    } finally {
      setBusy(null);
    }
  };

  const resolve = (flag: Flag, outcome: "CLEARED" | "ACTIONED") =>
    run(flag.id, () => apiFetch(`/admin/flags/${flag.id}/resolve`, { method: "POST", body: JSON.stringify({ outcome, note: (notes[flag.id] ?? "").trim() }) }));

  const freeze = (flag: Flag) =>
    run(flag.id, () => apiFetch(`/admin/identities/${flag.identityId}/freeze`, { method: "POST", body: JSON.stringify({ reason: (notes[flag.id] ?? "").trim() }) }));

  const markRefunded = (refund: Refund) =>
    run(refund.id, () => apiFetch(`/admin/refunds/${refund.id}/done`, { method: "POST", body: JSON.stringify({ note: (notes[refund.id] ?? "").trim() }) }));

  const unfreeze = (flag: Flag) => run(flag.id, () => apiFetch(`/admin/identities/${flag.identityId}/unfreeze`, { method: "POST" }));

  if (notStaff) {
    return (
      <section className="mx-auto max-w-[44rem] px-5 pb-10 pt-8 sm:px-10">
        <PageHeading title="Staff only">This page is for the 2kay team. If you should have access, ask the person who runs the platform.</PageHeading>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-[70rem] px-5 pb-10 pt-4 sm:px-10">
      <PageHeading title="Review queue">Activity that looks unusual. Flags never stop a payment. You decide what happens next.</PageHeading>

      <div className="mt-8 inline-flex gap-1 rounded-full border-2 border-line p-1" role="tablist">
        {TABS.map((t) => (
          <button key={t.value} role="tab" aria-selected={tab === t.value} onClick={() => setTab(t.value)} className={`h-11 rounded-full px-6 text-base font-bold transition-colors ${tab === t.value ? "bg-bottle text-white" : "hover:bg-mint"}`}>
            {t.label}
          </button>
        ))}
      </div>

      {error && <p className="mt-6 font-semibold text-coral" role="alert">{error}</p>}
      {!error && !flags && !refunds && <div className="mt-6 h-28 animate-pulse rounded-2xl bg-white" aria-label="Loading" />}

      {flags && flags.length === 0 && (
        <div className="mt-6 rounded-[1.75rem] bg-white p-10 text-center">
          <p className="text-xl font-extrabold">{tab === "OPEN" ? "Nothing to review" : "Nothing here yet"}</p>
          <p className="mt-2 text-bottle-soft">{tab === "OPEN" ? "New flags appear here as soon as a gift or withdrawal trips a rule." : "Flags you resolve show up here."}</p>
        </div>
      )}

      {refunds && refunds.length === 0 && (
        <div className="mt-6 rounded-[1.75rem] bg-white p-10 text-center">
          <p className="text-xl font-extrabold">No refunds due</p>
          <p className="mt-2 text-bottle-soft">Gifts to handles nobody claimed in 30 days appear here.</p>
        </div>
      )}
      <ul className="mt-6 space-y-4">
        {refunds?.map((r) => {
          const note = notes[r.id] ?? "";
          return (
            <li key={r.id} className="rounded-[1.75rem] bg-white p-5 sm:p-7">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="flex items-center gap-1.5 text-lg font-bold"><PlatformIcon platform={r.recipient.platform} size={16} />@{r.recipient.username} never claimed this gift</p>
                  <p className="mt-2 break-all text-[0.95rem]"><span className="text-bottle-soft">Send back to </span><span className="font-bold">{r.senderEmail}</span></p>
                  <p className="mt-1 text-[0.95rem] text-bottle-soft">Paid {when(r.fundedAt)} · Kora reference {r.koraReference}</p>
                </div>
                <div className="text-right">
                  <p className="font-display text-2xl font-extrabold tracking-tight">{formatNaira(r.amountKobo / 100)}</p>
                  {r.paymentCurrency !== "NGN" && r.paymentAmount !== null && <p className="text-sm text-bottle-soft">Paid {(r.paymentAmount / 100).toLocaleString("en-NG")} {r.paymentCurrency}</p>}
                </div>
              </div>
              <label htmlFor={`note-${r.id}`} className="mb-2 mt-5 block text-sm font-bold">How did you send it back?</label>
              <textarea id={`note-${r.id}`} value={note} onChange={(e) => setNotes((n) => ({ ...n, [r.id]: e.target.value }))} rows={2} maxLength={300} placeholder="For example: refunded on the Kora dashboard, ref 123" className="w-full rounded-2xl border-2 border-line bg-white px-4 py-3 text-base focus:border-bottle focus:outline-none" />
              <div className="mt-3"><Button size="sm" disabled={note.trim().length < 3 || busy === r.id} loading={busy === r.id} onClick={() => markRefunded(r)}>Mark as sent back</Button></div>
              {rowError[r.id] && <p className="mt-2 font-semibold text-coral" role="alert">{rowError[r.id]}</p>}
            </li>
          );
        })}
        {flags?.map((flag) => {
          const note = notes[flag.id] ?? "";
          const noteOk = note.trim().length >= 3;
          const amount = flag.subject.amountKobo !== undefined ? formatNaira(flag.subject.amountKobo / 100) : null;
          return (
            <li key={flag.id} className="rounded-[1.75rem] bg-white p-5 sm:p-7">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <span className="inline-block rounded-full bg-[#fff1c2] px-3 py-1 text-sm font-bold text-[#6b4e00]">{KINDS[flag.kind] ?? flag.kind}</span>
                  <p className="mt-3 text-lg font-bold">{flag.detail}</p>
                </div>
                {amount && <p className="font-display text-2xl font-extrabold tracking-tight">{amount}</p>}
              </div>

              <dl className="mt-4 grid gap-x-8 gap-y-2 text-[0.95rem] sm:grid-cols-2">
                {flag.handle && (
                  <div className="flex items-center gap-2">
                    <dt className="text-bottle-soft">Handle</dt>
                    <dd className="flex items-center gap-1.5 font-bold"><PlatformIcon platform={flag.handle.platform} size={15} />@{flag.handle.username}{flag.handle.frozen && <span className="ml-1 rounded-full bg-[#fbd9d3] px-2 py-0.5 text-xs text-[#8a1f10]">Frozen</span>}</dd>
                  </div>
                )}
                {flag.handle?.ownerEmail && <div className="flex gap-2"><dt className="text-bottle-soft">Owner</dt><dd className="break-all font-bold">{flag.handle.ownerEmail}</dd></div>}
                {flag.subject.senderEmail && <div className="flex gap-2"><dt className="text-bottle-soft">Sender</dt><dd className="break-all font-bold">{flag.subject.senderEmail}</dd></div>}
                <div className="flex gap-2"><dt className="text-bottle-soft">Flagged</dt><dd className="font-bold">{when(flag.createdAt)}</dd></div>
              </dl>

              {flag.status === "OPEN" ? (
                <div className="mt-5 border-t-2 border-mist pt-5">
                  <label htmlFor={`note-${flag.id}`} className="mb-2 block text-sm font-bold">Your note</label>
                  <textarea
                    id={`note-${flag.id}`}
                    value={note}
                    onChange={(e) => setNotes((n) => ({ ...n, [flag.id]: e.target.value }))}
                    rows={2}
                    maxLength={300}
                    placeholder="What did you check, and what did you decide?"
                    className="w-full rounded-2xl border-2 border-line bg-white px-4 py-3 text-base focus:border-bottle focus:outline-none"
                  />
                  <div className="mt-3 flex flex-wrap gap-3">
                    <Button size="sm" disabled={!noteOk || busy === flag.id} loading={busy === flag.id} onClick={() => resolve(flag, "CLEARED")}>Looks fine</Button>
                    <Button size="sm" variant="outline" disabled={!noteOk || busy === flag.id} onClick={() => resolve(flag, "ACTIONED")}>Mark as actioned</Button>
                    {flag.identityId && flag.handle && !flag.handle.frozen && (
                      <Button size="sm" variant="danger" disabled={!noteOk || busy === flag.id} onClick={() => freeze(flag)}>Freeze withdrawals</Button>
                    )}
                    {flag.identityId && flag.handle?.frozen && (
                      <Button size="sm" variant="outline" disabled={busy === flag.id} onClick={() => unfreeze(flag)}>Unfreeze handle</Button>
                    )}
                  </div>
                  <p className="mt-2 text-sm text-bottle-soft">A frozen handle keeps its balance and can still receive gifts. Nothing can be withdrawn.</p>
                  {rowError[flag.id] && <p className="mt-2 font-semibold text-coral" role="alert">{rowError[flag.id]}</p>}
                </div>
              ) : (
                <p className="mt-5 rounded-2xl bg-mist p-4 text-[0.95rem]">
                  <span className="font-bold">{flag.status === "CLEARED" ? "Cleared" : "Actioned"} {when(flag.resolvedAt)}.</span> {flag.note}
                </p>
              )}
            </li>
          );
        })}
      </ul>

      <ExportRecords />
    </section>
  );
}