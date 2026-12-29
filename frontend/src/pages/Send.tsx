import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { Minus, Plus } from "lucide-react";
import { apiFetch, ApiError } from "../lib/api";
import { useAuth } from "../auth/useAuth";
import { DEFAULT_CURRENCY, MAX_TOKENS, MIN_TOKENS, NAIRA_PER_TOKEN, PAY_CURRENCIES, QUICK_TOKENS, formatNaira } from "../lib/money";
import Button from "../components/Button";
import { FormError, SelectField, TextArea, TextField } from "../components/Field";
import { platformFromSlug } from "../components/PlatformIcon";
import PlatformPicker from "../components/PlatformPicker";
import type { Platform } from "../components/PlatformIcon";
import Ticket from "../components/Ticket";

interface CampaignInfo {
  title: string;
  closed: boolean;
  handle: { platform: Platform; username: string };
}

export default function Send() {
  const { token } = useAuth();
  const params = useParams(); // a shared link like /to/x/ada_codes fills these in
  const [platform, setPlatform] = useState<Platform>(platformFromSlug(params.platform) ?? "TELEGRAM");
  const [username, setUsername] = useState(params.handle ?? "");
  const campaignSlug = useSearchParams()[0].get("campaign"); // set when giving to a fundraiser
  const [campaign, setCampaign] = useState<CampaignInfo | null>(null);
  const [tokens, setTokens] = useState(10);
  const [currency, setCurrency] = useState<string>(DEFAULT_CURRENCY);
  const [message, setMessage] = useState("");
  const [anonymous, setAnonymous] = useState(false);
  const [senderName, setSenderName] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!campaignSlug) return;
    apiFetch(`/campaigns/${encodeURIComponent(campaignSlug)}`)
      .then((d) => {
        setCampaign(d.campaign);
        setPlatform(d.campaign.handle.platform);
        setUsername(d.campaign.handle.username);
      })
      .catch((err) => setError(err instanceof ApiError ? err.message : "We couldn't load this fundraiser."));
  }, [campaignSlug]);

  const handle = username.replace(/^@/, "").trim();
  const valid = Number.isInteger(tokens) && tokens >= MIN_TOKENS && tokens <= MAX_TOKENS;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!valid) return setError(`Choose between ${MIN_TOKENS} and ${MAX_TOKENS} tokens.`);
    setLoading(true);
    try {
      const body: Record<string, unknown> = {
        platform,
        username: handle,
        tokens,
        paymentCurrency: currency,
        anonymous,
        ...(campaignSlug ? { campaignSlug } : {}),
        ...(message.trim() ? { message: message.trim() } : {}),
        ...(!anonymous && senderName.trim() ? { senderName: senderName.trim() } : {}),
        ...(!token ? { senderEmail: email.trim() } : {}),
      };
      const data = await apiFetch("/gifts", { method: "POST", body: JSON.stringify(body) });
      window.location.assign(data.checkoutUrl);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
      setLoading(false);
    }
  }

  const cur = PAY_CURRENCIES.find((c) => c.code === currency);
  const naira = valid ? tokens * NAIRA_PER_TOKEN : 0;
  const bump = (by: number) => setTokens((t) => Math.min(MAX_TOKENS, Math.max(MIN_TOKENS, (Number.isNaN(t) ? 0 : t) + by)));

  return (
    <section className="mx-auto grid max-w-[85rem] grid-cols-[minmax(0,1fr)] gap-8 px-5 pb-6 pt-4 sm:px-10 lg:grid-cols-[1.1fr_0.9fr] lg:gap-10 lg:pt-8">
      <form onSubmit={submit} className="min-w-0">
        <h1 className="text-[2.4rem] font-extrabold leading-[1.03] tracking-tight sm:text-5xl">{campaign ? `Give to ${campaign.title}` : "Send a gift"}</h1>
        <p className="mt-3 max-w-xl text-lg text-bottle-soft">{campaign ? `Your gift goes to @${campaign.handle.username}. Pay in your own currency.` : "Pay in your own currency. The person gets naira."}</p>
        {!campaign && <p className="mt-2 text-bottle-soft">Sending to several people? <Link to="/send/bulk" className="font-bold text-bottle underline decoration-pay decoration-[3px] underline-offset-[6px]">Pay once for many gifts</Link>.</p>}

        <div className="mt-8 space-y-6 rounded-[2rem] bg-white p-5 sm:p-8">
          {error && <FormError>{error}</FormError>}

          {!campaignSlug && <PlatformPicker legend="Where is the person?" value={platform} onChange={setPlatform} />}
          {!campaignSlug && <TextField label="Their handle" placeholder="@username" required autoCapitalize="none" autoCorrect="off" value={username} onChange={(e) => setUsername(e.target.value)} />}

          <div>
            <label htmlFor="tokens" className="mb-2.5 block text-sm font-bold">Tokens</label>
            <div className="flex items-center gap-3">
              <button type="button" onClick={() => bump(-5)} aria-label="5 fewer tokens" className="grid size-[3.25rem] shrink-0 place-items-center rounded-2xl border-2 border-line bg-white transition-colors hover:border-bottle"><Minus size={20} aria-hidden="true" /></button>
              <input id="tokens" type="number" inputMode="numeric" min={MIN_TOKENS} max={MAX_TOKENS} required value={Number.isNaN(tokens) ? "" : tokens} onChange={(e) => setTokens(e.target.valueAsNumber)} className="h-[3.25rem] min-w-0 flex-1 rounded-2xl border-2 border-line bg-white px-4 text-center text-xl font-extrabold focus:border-pay focus:outline-none focus:ring-4 focus:ring-pay/25" />
              <button type="button" onClick={() => bump(5)} aria-label="5 more tokens" className="grid size-[3.25rem] shrink-0 place-items-center rounded-2xl border-2 border-line bg-white transition-colors hover:border-bottle"><Plus size={20} aria-hidden="true" /></button>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {QUICK_TOKENS.map((q) => (
                <button type="button" key={q} onClick={() => setTokens(q)} className={`h-10 rounded-full border-2 px-5 text-[0.95rem] font-bold transition-colors ${tokens === q ? "border-bottle bg-bottle text-white" : "border-line hover:border-bottle"}`}>
                  {q}
                </button>
              ))}
            </div>
            <p className="mt-3 text-sm text-bottle-soft">{valid ? `They get ${formatNaira(naira)}. One token is ${formatNaira(NAIRA_PER_TOKEN)}.` : `Choose between ${MIN_TOKENS} and ${MAX_TOKENS} tokens.`}</p>
          </div>

          {PAY_CURRENCIES.length > 1 && (
            <SelectField label="You pay in" value={currency} onChange={(e) => setCurrency(e.target.value)}>
              {PAY_CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>{c.code} ({c.symbol})</option>
              ))}
            </SelectField>
          )}

          <TextArea label="Message (optional)" rows={3} maxLength={280} value={message} onChange={(e) => setMessage(e.target.value)} />

          <label className="flex cursor-pointer items-center gap-3 font-semibold">
            <input type="checkbox" checked={anonymous} onChange={(e) => setAnonymous(e.target.checked)} className="size-5 accent-[#0b3d33]" />
            Send anonymously
          </label>

          {!anonymous && <TextField label="Your name (optional)" maxLength={50} hint="Shown to the person with your message." value={senderName} onChange={(e) => setSenderName(e.target.value)} />}

          {!token && <TextField label="Your email" type="email" required autoComplete="email" hint="We use it for your payment receipt." value={email} onChange={(e) => setEmail(e.target.value)} />}

          <div className="flex items-baseline justify-between gap-3 border-t-2 border-dotted border-line pt-5">
            <span className="font-semibold text-bottle-soft">You pay</span>
            <strong className="font-display text-2xl font-extrabold tracking-tight">{cur?.code === "NGN" ? formatNaira(naira) : `in ${cur?.code}`}</strong>
          </div>
          <Button type="submit" size="lg" full loading={loading}>Continue to payment</Button>
        </div>
      </form>

      <aside className="min-w-0 lg:sticky lg:top-6 lg:self-start">
        <div className="rounded-[2rem] bg-pay p-5 sm:p-10">
          <Ticket payCode={currency} handle={handle} platform={platform} naira={naira} message={message.trim()} from={anonymous ? "Anonymous" : senderName.trim()} />
          <p className="mt-6 text-center text-sm font-semibold text-bottle/80">
            {cur?.code === "NGN" ? "You pay the naira amount at checkout." : `The exact ${cur?.code} amount shows at checkout.`}
          </p>
        </div>
        <div className="mt-4 rounded-[1.75rem] bg-night p-6 text-white">
          <h2 className="text-lg font-extrabold">What happens next</h2>
          <p className="mt-2 text-white/75">You pay by card through Kora. The gift waits on the handle until its owner logs in to claim it. If nobody claims it within 30 days, it is refunded to you. You get a receipt by email.</p>
        </div>
      </aside>
    </section>
  );
}