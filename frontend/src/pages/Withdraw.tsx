import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { CheckCircle2, Clock, XCircle } from "lucide-react";
import { apiFetch, ApiError } from "../lib/api";
import { NAIRA_PER_TOKEN, formatNaira } from "../lib/money";
import Button, { ButtonLink } from "../components/Button";
import PageHeading from "../components/PageHeading";
import PinInput from "../components/PinInput";
import StatusPanel from "../components/StatusPanel";
import { FormError, SelectField, TextField } from "../components/Field";

interface Identity { id: string; platform: string; username: string; balanceKobo: number }
interface Bank { name: string; code: string }
interface ForeignOption { code: string; country: string; operators: string[]; minAmount: number; numberExample: string }
interface Options { minTokens: number; foreign: { maxTokens: number; currencies: ForeignOption[] } }
interface Quote { quoteToken: string; currency: string; tokens: number; rate: number; toAmount: number; expiresAt: string }
interface Withdrawal { id: string; status: string; amountKobo: number; payoutCurrency?: string | null; payoutAmount?: number | string | null; destinationName?: string | null; createdAt: string }

const OPERATOR_NAMES: Record<string, string> = { "mtn-gh": "MTN Mobile Money", "safaricom-ke": "M-Pesa (Safaricom)" };

const STATUS: Record<string, { label: string; tone: string }> = {
  PAID: { label: "Paid", tone: "bg-mint text-bottle" },
  PROCESSING: { label: "On its way", tone: "bg-[#fff1c2] text-[#6b4e00]" },
  PENDING: { label: "On its way", tone: "bg-[#fff1c2] text-[#6b4e00]" },
  NEEDS_REVIEW: { label: "Being checked", tone: "bg-[#fff1c2] text-[#6b4e00]" },
  FAILED: { label: "Failed", tone: "bg-[#fbd9d3] text-[#8a1f10]" },
};

function useCountdown(expiresAt: string | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!expiresAt) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [expiresAt]);
  return expiresAt ? Math.max(0, Math.ceil((new Date(expiresAt).getTime() - now) / 1000)) : 0;
}

export default function Withdraw() {
  const [identities, setIdentities] = useState<Identity[] | null>(null);
  const [verified, setVerified] = useState<boolean | null>(null);
  const [hasPin, setHasPin] = useState<boolean | null>(null);
  const [pin, setPin] = useState("");
  const [options, setOptions] = useState<Options | null>(null);
  const [banks, setBanks] = useState<Bank[]>([]);
  const [history, setHistory] = useState<Withdrawal[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [identityId, setIdentityId] = useState("");
  const [destination, setDestination] = useState("NGN");
  const [tokens, setTokens] = useState(5);
  const [bankCode, setBankCode] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [mobile, setMobile] = useState("");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Withdrawal | null>(null);

  const seconds = useCountdown(quote?.expiresAt ?? null);

  function loadHistory() {
    apiFetch("/withdrawals").then((d) => setHistory(d.withdrawals ?? [])).catch(() => undefined);
  }

  useEffect(() => {
    Promise.all([apiFetch("/identities"), apiFetch("/kyc"), apiFetch("/withdrawals/options"), apiFetch("/pin")])
      .then(([i, k, o, p]) => {
        setHasPin(Boolean(p.hasPin));
        setIdentities(i.identities);
        setIdentityId(i.identities[0]?.id ?? "");
        setVerified(Boolean(k.verified));
        setOptions(o);
      })
      .catch((err) => setLoadError(err instanceof ApiError ? err.message : "Something went wrong. Try again."));
    apiFetch("/banks").then((d) => setBanks(d.banks ?? [])).catch(() => undefined);
    loadHistory();
  }, []);

  const identity = identities?.find((i) => i.id === identityId);
  const balanceTokens = identity ? Math.floor(identity.balanceKobo / 100 / NAIRA_PER_TOKEN) : 0;
  const foreign = options?.foreign.currencies.find((c) => c.code === destination);
  const isForeign = destination !== "NGN";
  const maxTokens = isForeign ? Math.min(balanceTokens, options?.foreign.maxTokens ?? 50) : balanceTokens;
  const minTokens = options?.minTokens ?? 5;
  const tokensOk = Number.isInteger(tokens) && tokens >= minTokens && tokens <= maxTokens;

  const choices = useMemo(() => [{ code: "NGN", label: "Nigerian bank" }, ...(options?.foreign.currencies ?? []).map((c) => ({ code: c.code, label: `${c.country} mobile money` }))], [options]);

  function pick(code: string) {
    setDestination(code);
    setQuote(null);
    setError(null);
  }

  async function fail(err: unknown) {
    setError(err instanceof ApiError ? ((err.code === "LIMIT_EXCEEDED" || err.code === "FUNDS_LOCKED") && err.issues[0]) || err.message : "Something went wrong. Try again.");
  }

  async function submitBank(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const d = await apiFetch("/withdrawals", { method: "POST", body: JSON.stringify({ identityId, tokens, bankCode, accountNumber, pin }) });
      setPin("");
      setResult(d.withdrawal);
      loadHistory();
    } catch (err) {
      setPin("");
      await fail(err);
    } finally {
      setBusy(false);
    }
  }

  async function getQuote(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const d = await apiFetch("/withdrawals/quote", { method: "POST", body: JSON.stringify({ identityId, tokens, currency: destination }) });
      setQuote(d.quote);
    } catch (err) {
      await fail(err);
    } finally {
      setBusy(false);
    }
  }

  async function confirmForeign(e: FormEvent) {
    e.preventDefault();
    if (!quote || !foreign) return;
    setError(null);
    setBusy(true);
    try {
      const d = await apiFetch("/withdrawals", { method: "POST", body: JSON.stringify({ quoteToken: quote.quoteToken, operator: foreign.operators[0], mobileNumber: mobile, pin }) });
      setPin("");
      setResult(d.withdrawal);
      setQuote(null);
      loadHistory();
    } catch (err) {
      setPin("");
      await fail(err);
    } finally {
      setBusy(false);
    }
  }

  const loadingCard = <section className="mx-auto max-w-[70rem] px-5 pt-4 sm:px-10"><div className="h-60 animate-pulse rounded-[2rem] bg-white" aria-label="Loading" /></section>;
  if (loadError) return <section className="mx-auto max-w-[70rem] px-5 pt-4 sm:px-10"><FormError>{loadError}</FormError></section>;
  if (!identities || verified === null || hasPin === null || !options) return loadingCard;

  if (result) {
    const failed = result.status === "FAILED";
    const paid = result.status === "PAID";
    return (
      <StatusPanel
        tone={failed ? "bad" : paid ? "good" : "wait"}
        icon={failed ? <XCircle size={40} /> : paid ? <CheckCircle2 size={40} /> : <Clock size={40} />}
        title={failed ? "The withdrawal failed" : paid ? "Money sent" : "Your money is on its way"}
        actions={
          <>
            <ButtonLink to="/dashboard" size="lg" full>Back to dashboard</ButtonLink>
            <Button variant="ghost" className="mx-auto mt-1" onClick={() => setResult(null)}>Make another withdrawal</Button>
          </>
        }
      >
        {failed
          ? "Your balance has not been changed. Try again."
          : result.status === "NEEDS_REVIEW"
            ? "We're double-checking this payout. Your balance is held until it's confirmed. Nothing more to do."
            : `${formatNaira(result.amountKobo / 100)} is being paid out. Bank transfers usually arrive within minutes.`}
      </StatusPanel>
    );
  }

  if (!verified) {
    return (
      <StatusPanel tone="wait" icon={<Clock size={40} />} title="Verify your identity first" actions={<ButtonLink to="/verify" size="lg" full>Verify with BVN</ButtonLink>}>
        We need to confirm your BVN once before any money can leave your balance.
      </StatusPanel>
    );
  }

  if (!hasPin) {
    return (
      <StatusPanel tone="wait" icon={<Clock size={40} />} title="Set a withdrawal PIN first" actions={<ButtonLink to="/pin" size="lg" full>Set my PIN</ButtonLink>}>
        Choose a 4-digit PIN once. You'll enter it whenever you withdraw.
      </StatusPanel>
    );
  }

  if (identities.length === 0) {
    return (
      <StatusPanel tone="wait" icon={<Clock size={40} />} title="Nothing to withdraw yet" actions={<ButtonLink to="/claim" size="lg" full>Claim a handle</ButtonLink>}>
        Claim a handle to collect the gifts sent to it first.
      </StatusPanel>
    );
  }

  const receiveText = isForeign
    ? quote ? `${quote.toAmount.toLocaleString("en", { maximumFractionDigits: 2 })} ${quote.currency}` : "Shown before you confirm"
    : tokensOk ? formatNaira(tokens * NAIRA_PER_TOKEN) : "-";
  const afterText = tokensOk && identity ? formatNaira(identity.balanceKobo / 100 - tokens * NAIRA_PER_TOKEN) : "-";

  return (
    <section className="mx-auto max-w-[70rem] px-5 pb-6 pt-4 sm:px-10">
      <PageHeading title="Withdraw">Move a handle's balance to a bank account or mobile money.</PageHeading>

      <div className="mt-8 grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-6 rounded-[2rem] bg-white p-5 sm:p-9">
          {error && <FormError>{error}</FormError>}

          <SelectField label="From" value={identityId} onChange={(e) => { setIdentityId(e.target.value); setQuote(null); }}>
            {identities.map((i) => <option key={i.id} value={i.id}>@{i.username} ({formatNaira(i.balanceKobo / 100)})</option>)}
          </SelectField>

          <fieldset>
            <legend className="mb-2.5 text-sm font-bold">Send it to</legend>
            <div className="grid gap-2.5 sm:grid-cols-3">
              {choices.map((c) => (
                <label key={c.code} className={`flex min-h-[3.5rem] cursor-pointer items-center rounded-2xl border-2 px-4 py-2 text-[0.95rem] font-bold transition-colors has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-pay ${destination === c.code ? "border-bottle bg-bottle text-white" : "border-line bg-white hover:border-bottle"}`}>
                  <input type="radio" name="destination" className="sr-only" checked={destination === c.code} onChange={() => pick(c.code)} />
                  {c.label}
                </label>
              ))}
            </div>
          </fieldset>

          <TextField label="Tokens" type="number" inputMode="numeric" min={minTokens} max={maxTokens} required value={Number.isNaN(tokens) ? "" : tokens} disabled={Boolean(quote)} onChange={(e) => setTokens(e.target.valueAsNumber)} hint={tokensOk ? `${formatNaira(tokens * NAIRA_PER_TOKEN)} from your balance.` : maxTokens < minTokens ? `You need at least ${minTokens} tokens to withdraw.` : `Choose between ${minTokens} and ${maxTokens} tokens.`} />

          {!isForeign && (
            <form onSubmit={submitBank} className="space-y-6">
              <SelectField label="Bank" required value={bankCode} onChange={(e) => setBankCode(e.target.value)}>
                <option value="" disabled>Choose your bank</option>
                {banks.map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}
              </SelectField>
              <TextField label="Account number" inputMode="numeric" maxLength={10} required hint="The account name must match your verified name." value={accountNumber} onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, ""))} />
              <PinInput label="Withdrawal PIN" value={pin} onChange={setPin} hint="Forgot it? Change it from your account menu." />
              <Button type="submit" size="lg" full loading={busy} disabled={!tokensOk || accountNumber.length !== 10 || !bankCode || pin.length !== 4}>Withdraw {tokensOk ? formatNaira(tokens * NAIRA_PER_TOKEN) : ""}</Button>
            </form>
          )}

          {isForeign && foreign && !quote && (
            <form onSubmit={getQuote} className="space-y-4">
              <p className="text-bottle-soft">Up to {options.foreign.maxTokens} tokens at a time. We show the exact {foreign.code} amount before you confirm.</p>
              <Button type="submit" size="lg" full loading={busy} disabled={!tokensOk}>See the {foreign.code} amount</Button>
            </form>
          )}

          {isForeign && foreign && quote && (
            <form onSubmit={confirmForeign} className="space-y-6">
              <div className={`rounded-2xl p-4 font-semibold ${seconds > 0 ? "bg-[#fff1c2] text-[#4d3900]" : "bg-[#fbd9d3] text-[#8a1f10]"}`}>
                {seconds > 0 ? `Rate locked for ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}` : "This rate has expired."}
                <span className="mt-1 block text-[0.95rem] font-normal">1 {quote.currency} = {formatNaira(quote.rate)}. If the time runs out, get a new rate.</span>
              </div>
              <TextField label={`${OPERATOR_NAMES[foreign.operators[0]] ?? "Mobile money"} number`} inputMode="numeric" required hint={`With country code, digits only. Example: ${foreign.numberExample}`} value={mobile} onChange={(e) => setMobile(e.target.value.replace(/\D/g, ""))} />
              <PinInput label="Withdrawal PIN" value={pin} onChange={setPin} hint="Forgot it? Change it from your account menu." />
              {seconds > 0 ? (
                <Button type="submit" size="lg" full loading={busy} disabled={mobile.length < 8 || pin.length !== 4}>Confirm and withdraw</Button>
              ) : (
                <Button type="button" size="lg" full onClick={() => setQuote(null)}>Get a new rate</Button>
              )}
              <Button type="button" variant="ghost" className="mx-auto" onClick={() => setQuote(null)}>Change amount</Button>
            </form>
          )}
        </div>

        <aside className="space-y-5">
          <div className="rounded-[1.75rem] bg-night p-6 text-white sm:p-7">
            <h2 className="text-xl font-extrabold">Summary</h2>
            <dl className="mt-5 space-y-3">
              <div className="flex justify-between gap-4"><dt className="text-white/70">You withdraw</dt><dd className="font-bold">{tokensOk ? formatNaira(tokens * NAIRA_PER_TOKEN) : "-"}</dd></div>
              <div className="flex justify-between gap-4"><dt className="text-white/70">Balance after</dt><dd className="font-bold">{afterText}</dd></div>
              <div className="flex justify-between gap-4 border-t-2 border-dotted border-rule pt-3"><dt className="text-white/70">They receive</dt><dd className="text-right font-display text-lg font-extrabold tracking-tight">{receiveText}</dd></div>
            </dl>
          </div>
          <div className="rounded-[1.75rem] bg-white p-6 sm:p-7">
            <h2 className="text-xl font-extrabold">Before you go</h2>
            <p className="mt-2 text-bottle-soft">Bank accounts must be in your verified name. Mobile money payouts are converted at the locked rate. Most withdrawals arrive within minutes.</p>
          </div>
        </aside>
      </div>

      {history.length > 0 && (
        <div className="mt-5 rounded-[1.75rem] bg-white p-5 sm:p-7">
          <h2 className="text-2xl font-extrabold">Recent withdrawals</h2>
          <ul className="mt-5 space-y-3">
            {history.map((w) => {
              const s = STATUS[w.status] ?? { label: w.status, tone: "bg-mint text-bottle" };
              return (
                <li key={w.id} className="flex items-center justify-between gap-4 rounded-2xl bg-mist px-4 py-3.5">
                  <span className="min-w-0">
                    <strong className="block font-display tracking-tight">{formatNaira(w.amountKobo / 100)}</strong>
                    <span className="block truncate text-sm text-bottle-soft">{new Date(w.createdAt).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" })}{w.payoutCurrency && w.payoutCurrency !== "NGN" ? ` as ${w.payoutCurrency}` : ""}</span>
                  </span>
                  <span className={`shrink-0 rounded-full px-3 py-1 text-sm font-bold ${s.tone}`}>{s.label}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}