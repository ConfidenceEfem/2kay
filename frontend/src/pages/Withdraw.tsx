import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { CheckCircle2, Clock, XCircle } from "lucide-react";
import { apiFetch, ApiError } from "../lib/api";
import { NAIRA_PER_TOKEN, formatNaira } from "../lib/money";
import Button, { ButtonLink } from "../components/Button";
import { FormError, SelectField, TextField } from "../components/Field";

interface Identity { id: string; platform: string; username: string; balanceKobo: number }
interface Bank { name: string; code: string }
interface ForeignOption { code: string; country: string; operators: string[]; minAmount: number; numberExample: string }
interface Options { minTokens: number; foreign: { maxTokens: number; currencies: ForeignOption[] } }
interface Quote { quoteToken: string; currency: string; tokens: number; rate: number; toAmount: number; expiresAt: string }
interface Withdrawal { id: string; status: string; amountKobo: number; payoutCurrency?: string | null; payoutAmount?: number | string | null; destinationName?: string | null; createdAt: string }

const OPERATOR_NAMES: Record<string, string> = { "mtn-gh": "MTN Mobile Money", "safaricom-ke": "M-Pesa (Safaricom)" };

const STATUS: Record<string, { label: string; tone: string }> = {
  PAID: { label: "Paid", tone: "bg-pay-soft text-bottle" },
  PROCESSING: { label: "On its way", tone: "bg-marigold/40 text-bottle" },
  PENDING: { label: "On its way", tone: "bg-marigold/40 text-bottle" },
  NEEDS_REVIEW: { label: "Being checked", tone: "bg-marigold/40 text-bottle" },
  FAILED: { label: "Failed", tone: "bg-coral/10 text-coral" },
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
    setError(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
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

  if (loadError) return <section className="mx-auto max-w-xl px-6 pt-12"><FormError>{loadError}</FormError></section>;
  if (!identities || verified === null || hasPin === null || !options) return <section className="mx-auto max-w-xl px-6 pt-12"><div className="h-48 animate-pulse rounded-3xl bg-mint" aria-label="Loading" /></section>;

  if (result) {
    const failed = result.status === "FAILED";
    const paid = result.status === "PAID";
    return (
      <section className="mx-auto max-w-lg px-6 py-20 text-center">
        <div className={`mx-auto grid size-20 place-items-center rounded-full ${failed ? "bg-coral/10" : "bg-pay-soft"}`}>
          {failed ? <XCircle size={44} className="text-coral" /> : paid ? <CheckCircle2 size={44} className="text-pay-deep" /> : <Clock size={44} />}
        </div>
        <h1 className="mt-6 font-display text-3xl font-bold tracking-tight">{failed ? "The withdrawal failed" : paid ? "Money sent" : "Your money is on its way"}</h1>
        <p className="mt-3 text-bottle-soft">
          {failed
            ? "Your balance has not been changed. Try again."
            : result.status === "NEEDS_REVIEW"
              ? "We're double-checking this payout. Your balance is held until it's confirmed. Nothing more to do."
              : `${formatNaira(result.amountKobo / 100)} is being paid out. Bank transfers usually arrive within minutes.`}
        </p>
        <ButtonLink to="/dashboard" size="lg" full className="mt-8">Back to my gifts</ButtonLink>
        <Button variant="ghost" full className="mt-2" onClick={() => setResult(null)}>Make another withdrawal</Button>
      </section>
    );
  }

  if (!verified) {
    return (
      <section className="mx-auto max-w-lg px-6 py-20 text-center">
        <h1 className="font-display text-3xl font-bold tracking-tight">Verify your identity first</h1>
        <p className="mt-3 text-bottle-soft">We need to confirm your BVN once before any money can leave your balance.</p>
        <ButtonLink to="/verify" size="lg" full className="mt-8">Verify with BVN</ButtonLink>
      </section>
    );
  }

  if (!hasPin) {
    return (
      <section className="mx-auto max-w-lg px-6 py-20 text-center">
        <h1 className="font-display text-3xl font-bold tracking-tight">Set a withdrawal PIN first</h1>
        <p className="mt-3 text-bottle-soft">Choose a 4-digit PIN once. You'll enter it whenever you withdraw.</p>
        <ButtonLink to="/pin" size="lg" full className="mt-8">Set my PIN</ButtonLink>
      </section>
    );
  }

  if (identities.length === 0) {
    return (
      <section className="mx-auto max-w-lg px-6 py-20 text-center">
        <h1 className="font-display text-3xl font-bold tracking-tight">Nothing to withdraw yet</h1>
        <p className="mt-3 text-bottle-soft">Claim a handle to collect the gifts sent to it first.</p>
        <ButtonLink to="/claim" size="lg" full className="mt-8">Claim a handle</ButtonLink>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-xl px-6 pt-10">
      <h1 className="font-display text-3xl font-bold tracking-tight">Withdraw</h1>
      <p className="mt-2 text-bottle-soft">Cash out a handle's balance to your bank or mobile money.</p>

      <div className="mt-8 space-y-6">
        {error && <FormError>{error}</FormError>}

        <SelectField label="From" value={identityId} onChange={(e) => { setIdentityId(e.target.value); setQuote(null); }}>
          {identities.map((i) => <option key={i.id} value={i.id}>@{i.username} ({formatNaira(i.balanceKobo / 100)})</option>)}
        </SelectField>

        <fieldset>
          <legend className="mb-1.5 text-sm font-semibold">Send it to</legend>
          <div className="flex flex-wrap gap-2">
            {choices.map((c) => (
              <label key={c.code} className={`cursor-pointer rounded-full border-2 px-4 py-2 text-sm font-semibold transition has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-bottle ${destination === c.code ? "border-pay bg-pay" : "border-bottle/12 bg-white hover:border-pay"}`}>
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
            <TextField label="Withdrawal PIN" type="password" inputMode="numeric" autoComplete="off" maxLength={4} required value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} hint="Forgot it? Change it from your dashboard." />
            <Button type="submit" size="lg" full loading={busy} disabled={!tokensOk || accountNumber.length !== 10 || !bankCode || pin.length !== 4}>Withdraw {tokensOk ? formatNaira(tokens * NAIRA_PER_TOKEN) : ""}</Button>
          </form>
        )}

        {isForeign && foreign && !quote && (
          <form onSubmit={getQuote} className="space-y-4">
            <p className="text-sm text-bottle-soft">Up to {options.foreign.maxTokens} tokens at a time. We show the exact {foreign.code} amount before you confirm.</p>
            <Button type="submit" size="lg" full loading={busy} disabled={!tokensOk}>See the {foreign.code} amount</Button>
          </form>
        )}

        {isForeign && foreign && quote && (
          <form onSubmit={confirmForeign} className="space-y-6">
            <div className="rounded-3xl bg-mint p-6">
              <p className="text-sm font-semibold text-bottle-soft">You'll receive</p>
              <p className="mt-1 font-display text-4xl font-extrabold tracking-tight">{quote.toAmount.toLocaleString("en", { maximumFractionDigits: 2 })} {quote.currency}</p>
              <p className="mt-2 text-sm text-bottle-soft">1 {quote.currency} = {formatNaira(quote.rate)}. {seconds > 0 ? `Rate held for ${seconds}s.` : "This rate has expired."}</p>
            </div>
            <TextField label={`${OPERATOR_NAMES[foreign.operators[0]] ?? "Mobile money"} number`} inputMode="numeric" required hint={`With country code, digits only. Example: ${foreign.numberExample}`} value={mobile} onChange={(e) => setMobile(e.target.value.replace(/\D/g, ""))} />
            <TextField label="Withdrawal PIN" type="password" inputMode="numeric" autoComplete="off" maxLength={4} required value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} hint="Forgot it? Change it from your dashboard." />
            {seconds > 0 ? (
              <Button type="submit" size="lg" full loading={busy} disabled={mobile.length < 8 || pin.length !== 4}>Confirm and withdraw</Button>
            ) : (
              <Button type="button" size="lg" full onClick={() => setQuote(null)}>Get a new rate</Button>
            )}
            <Button type="button" variant="ghost" full onClick={() => setQuote(null)}>Change amount</Button>
          </form>
        )}
      </div>

      {history.length > 0 && (
        <div className="mt-14">
          <h2 className="font-display text-2xl font-bold">Recent withdrawals</h2>
          <ul className="mt-5 space-y-3">
            {history.map((w) => {
              const s = STATUS[w.status] ?? { label: w.status, tone: "bg-mint text-bottle" };
              return (
                <li key={w.id} className="flex items-center justify-between gap-4 rounded-3xl border-2 border-bottle/10 bg-white px-5 py-4">
                  <span className="min-w-0">
                    <span className="block font-display font-bold">{formatNaira(w.amountKobo / 100)}</span>
                    <span className="block truncate text-sm text-bottle-soft">{new Date(w.createdAt).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" })}{w.payoutCurrency && w.payoutCurrency !== "NGN" ? ` as ${w.payoutCurrency}` : ""}</span>
                  </span>
                  <span className={`shrink-0 rounded-full px-3 py-1 text-sm font-semibold ${s.tone}`}>{s.label}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}