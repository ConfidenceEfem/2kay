import { useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router-dom";
import { Plus, Trash2 } from "lucide-react";
import { apiFetch, ApiError } from "../lib/api";
import { DEFAULT_CURRENCY, MAX_BULK_RECIPIENTS, MAX_BULK_TOKENS, MAX_TOKENS, NAIRA_PER_TOKEN, PAY_CURRENCIES, formatNaira } from "../lib/money";
import Button from "../components/Button";
import PageHeading from "../components/PageHeading";
import { FormError, SelectField, TextArea, TextField, controlClass } from "../components/Field";
import { PLATFORMS } from "../components/PlatformIcon";
import type { Platform } from "../components/PlatformIcon";

interface Row {
  id: number;
  platform: Platform;
  username: string;
  tokens: number;
}

let nextId = 1;
const newRow = (platform: Platform = "X", username = "", tokens = 5): Row => ({ id: nextId++, platform, username, tokens });
const clean = (username: string) => username.replace(/^@/, "").trim();

export default function BulkSend() {
  const [rows, setRows] = useState<Row[]>(() => [newRow(), newRow()]);
  const [currency, setCurrency] = useState<string>(DEFAULT_CURRENCY);
  const [message, setMessage] = useState("");
  const [anonymous, setAnonymous] = useState(false);
  const [senderName, setSenderName] = useState("");
  const [pastePlatform, setPastePlatform] = useState<Platform>("X");
  const [pasteTokens, setPasteTokens] = useState(5);
  const [pasteText, setPasteText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const filled = rows.filter((r) => clean(r.username) !== "");
  const totalTokens = filled.reduce((sum, r) => sum + (Number.isInteger(r.tokens) ? r.tokens : 0), 0);
  const rowsOk = filled.length > 0 && filled.every((r) => Number.isInteger(r.tokens) && r.tokens >= 1 && r.tokens <= MAX_TOKENS);
  const canSend = rowsOk && totalTokens <= MAX_BULK_TOKENS && filled.length <= MAX_BULK_RECIPIENTS;

  function update(id: number, change: Partial<Row>) {
    setRows((current) => current.map((r) => (r.id === id ? { ...r, ...change } : r)));
  }

  function addRow() {
    setRows((current) => (current.length >= MAX_BULK_RECIPIENTS ? current : [...current, newRow(current.at(-1)?.platform)]));
  }

  // One person per line: "@handle" or "@handle 20". Blank amounts use the amount chosen above the box.
  function addPasted() {
    const added = pasteText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [handle = "", amount] = line.split(/[\s,]+/);
        const tokens = amount && /^\d+$/.test(amount) ? Number(amount) : pasteTokens;
        return newRow(pastePlatform, clean(handle), tokens);
      });
    if (added.length === 0) return;

    setRows((current) => [...current.filter((r) => clean(r.username) !== ""), ...added].slice(0, MAX_BULK_RECIPIENTS));
    setPasteText("");
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const body = {
        recipients: filled.map((r) => ({ platform: r.platform, username: clean(r.username), tokens: r.tokens })),
        paymentCurrency: currency,
        anonymous,
        ...(message.trim() ? { message: message.trim() } : {}),
        ...(!anonymous && senderName.trim() ? { senderName: senderName.trim() } : {}),
      };
      const data = await apiFetch("/gifts/bulk", { method: "POST", body: JSON.stringify(body) });
      window.location.assign(data.checkoutUrl);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
      setLoading(false);
    }
  }

  const cur = PAY_CURRENCIES.find((c) => c.code === currency);

  const label = "mb-2.5 block text-sm font-bold";

  return (
    <section className="mx-auto max-w-[70rem] px-5 pb-6 pt-4 sm:px-10">
      <PageHeading title="Send to many">
        Pay once and gift up to {MAX_BULK_RECIPIENTS} handles. Need only one? <Link to="/send" className="font-bold text-bottle underline decoration-pay decoration-[3px] underline-offset-[6px]">Send a single gift</Link>.
      </PageHeading>

      <form onSubmit={submit} className="mt-8 grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[1.5fr_1fr]">
        <div className="min-w-0 space-y-7 rounded-[2rem] bg-white p-4 sm:p-9">
          {error && <FormError>{error}</FormError>}

          <fieldset>
            <legend className={label}>Who gets a gift</legend>
            <ul className="space-y-3">
              {rows.map((r, index) => (
                <li key={r.id} className="grid grid-cols-[1fr_6rem_3rem] items-center gap-2 rounded-[1.25rem] bg-mist p-3 sm:grid-cols-[8.5rem_1fr_6.5rem_3rem]">
                  <select aria-label={`Person ${index + 1}: platform`} className={`${controlClass} col-span-2 sm:col-span-1`} value={r.platform} onChange={(e) => update(r.id, { platform: e.target.value as Platform })}>
                    {PLATFORMS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                  </select>
                  <button type="button" aria-label={`Remove person ${index + 1}`} disabled={rows.length === 1} onClick={() => setRows((c) => c.filter((x) => x.id !== r.id))} className="grid size-12 place-items-center rounded-full text-bottle-soft transition hover:bg-coral/10 hover:text-coral disabled:opacity-30 sm:order-last">
                    <Trash2 size={18} aria-hidden="true" />
                  </button>
                  <input aria-label={`Person ${index + 1}: handle`} placeholder="@username" autoCapitalize="none" autoCorrect="off" className={controlClass} value={r.username} onChange={(e) => update(r.id, { username: e.target.value })} />
                  <input aria-label={`Person ${index + 1}: tokens`} type="number" inputMode="numeric" min={1} max={MAX_TOKENS} placeholder="Tokens" className={`${controlClass} col-span-2 sm:col-span-1`} value={Number.isNaN(r.tokens) ? "" : r.tokens} onChange={(e) => update(r.id, { tokens: e.target.valueAsNumber })} />
                </li>
              ))}
            </ul>
            <Button type="button" variant="outline" className="mt-4" onClick={addRow} disabled={rows.length >= MAX_BULK_RECIPIENTS}>
              <Plus size={18} aria-hidden="true" />
              Add a person
            </Button>
          </fieldset>

          <details className="rounded-[1.25rem] border-2 border-dashed border-line bg-mist p-5">
            <summary className="cursor-pointer font-bold">Paste a list instead</summary>
            <p className="mt-3 text-sm text-bottle-soft">One person per line, like <strong>@ada 20</strong>. A line with no number gets the amount below.</p>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <SelectField label="They are all on" value={pastePlatform} onChange={(e) => setPastePlatform(e.target.value as Platform)}>
                {PLATFORMS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
              </SelectField>
              <TextField label="Default tokens" type="number" inputMode="numeric" min={1} max={MAX_TOKENS} value={Number.isNaN(pasteTokens) ? "" : pasteTokens} onChange={(e) => setPasteTokens(e.target.valueAsNumber)} />
            </div>
            <div className="mt-4">
              <TextArea label="Handles" rows={5} placeholder={"@ada 20\n@grace\n@linus 5"} value={pasteText} onChange={(e) => setPasteText(e.target.value)} />
            </div>
            <Button type="button" className="mt-4" onClick={addPasted} disabled={!pasteText.trim()}>Add these to the list</Button>
          </details>

          {PAY_CURRENCIES.length > 1 && (
            <SelectField label="You pay in" value={currency} onChange={(e) => setCurrency(e.target.value)}>
              {PAY_CURRENCIES.map((c) => <option key={c.code} value={c.code}>{c.code} ({c.symbol})</option>)}
            </SelectField>
          )}

          <TextArea label="Message for everyone (optional)" rows={3} maxLength={280} value={message} onChange={(e) => setMessage(e.target.value)} />

          <label className="flex cursor-pointer items-center gap-3 font-semibold">
            <input type="checkbox" checked={anonymous} onChange={(e) => setAnonymous(e.target.checked)} className="size-5 accent-[#0b3d33]" />
            Send anonymously
          </label>

          {!anonymous && <TextField label="Your name (optional)" maxLength={50} hint="Shown to each person with your message." value={senderName} onChange={(e) => setSenderName(e.target.value)} />}
        </div>

        <aside className="space-y-5 lg:sticky lg:top-6">
          <div className="rounded-[1.75rem] bg-night p-6 text-white sm:p-7">
            <h2 className="text-xl font-extrabold">Summary</h2>
            <dl className="mt-5 space-y-3">
              <div className="flex justify-between gap-4"><dt className="text-white/70">People</dt><dd className="font-bold">{filled.length}</dd></div>
              <div className="flex justify-between gap-4"><dt className="text-white/70">Tokens</dt><dd className="font-bold">{totalTokens}</dd></div>
              <div className="flex justify-between gap-4 border-t-2 border-dotted border-rule pt-3"><dt className="text-white/70">You pay</dt><dd className="font-display text-xl font-extrabold tracking-tight">{cur?.code === "NGN" ? formatNaira(totalTokens * NAIRA_PER_TOKEN) : `in ${cur?.code}`}</dd></div>
            </dl>
            <p className="mt-4 text-sm text-white/65">
              {totalTokens > MAX_BULK_TOKENS
                ? `One payment can be at most ${MAX_BULK_TOKENS} tokens. Remove a few gifts.`
                : "One payment through Kora. Each person gets their own gift."}
            </p>
            <Button type="submit" variant="accent" size="lg" full loading={loading} disabled={!canSend} className="mt-6">Continue to payment</Button>
          </div>
        </aside>
      </form>
    </section>
  );
}