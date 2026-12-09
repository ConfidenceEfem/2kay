import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { apiFetch, ApiError } from "../lib/api";
import { useAuth } from "../auth/useAuth";
import { DEFAULT_CURRENCY, MAX_TOKENS, MIN_TOKENS, NAIRA_PER_TOKEN, PAY_CURRENCIES, QUICK_TOKENS, formatNaira } from "../lib/money";
import Button from "../components/Button";
import { FormError, SelectField, TextArea, TextField } from "../components/Field";
import PlatformIcon, { PLATFORMS, platformFromSlug } from "../components/PlatformIcon";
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

  return (
    <section className="mx-auto grid max-w-6xl gap-10 px-6 pt-10 lg:grid-cols-[1fr_0.9fr] lg:pt-14">
      <form onSubmit={submit} className="space-y-6">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight">{campaign ? `Give to ${campaign.title}` : "Send a gift"}</h1>
          <p className="mt-2 text-bottle-soft">{campaign ? `Your gift goes to @${campaign.handle.username}. Pay in your own currency.` : "Pay in your own currency. The person gets naira."}</p>
          {!campaign && <p className="mt-2 text-sm text-bottle-soft">Sending to several people? <Link to="/send/bulk" className="font-semibold underline decoration-pay decoration-2 underline-offset-4">Pay once for many gifts</Link>.</p>}
        </div>

        {error && <FormError>{error}</FormError>}

        {!campaignSlug && (
          <fieldset>
            <legend className="mb-1.5 text-sm font-semibold">Where is the person?</legend>
            <div className="grid grid-cols-3 gap-2">
              {PLATFORMS.map((p) => (
                <label key={p.value} className={`flex cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 px-3 py-3 font-semibold transition has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-bottle ${platform === p.value ? "border-pay bg-pay" : "border-bottle/12 bg-white hover:border-pay"}`}>
                  <input type="radio" name="platform" value={p.value} checked={platform === p.value} onChange={() => setPlatform(p.value)} className="sr-only" />
                  <PlatformIcon platform={p.value} size={17} />
                  {p.label}
                </label>
              ))}
            </div>
          </fieldset>
        )}

        {!campaignSlug && <TextField label="Their handle" placeholder="@username" required autoCapitalize="none" autoCorrect="off" value={username} onChange={(e) => setUsername(e.target.value)} />}

        <div>
          <TextField label="Tokens" type="number" inputMode="numeric" min={MIN_TOKENS} max={MAX_TOKENS} required value={Number.isNaN(tokens) ? "" : tokens} onChange={(e) => setTokens(e.target.valueAsNumber)} hint={valid ? `They get ${formatNaira(tokens * NAIRA_PER_TOKEN)}. One token is ${formatNaira(NAIRA_PER_TOKEN)}.` : `Choose between ${MIN_TOKENS} and ${MAX_TOKENS}.`} />
          <div className="mt-3 flex flex-wrap gap-2">
            {QUICK_TOKENS.map((q) => (
              <button type="button" key={q} onClick={() => setTokens(q)} className={`rounded-full border-2 px-4 py-1.5 text-sm font-semibold transition ${tokens === q ? "border-pay bg-pay" : "border-bottle/12 bg-white hover:border-pay"}`}>
                {q}
              </button>
            ))}
          </div>
        </div>

        <SelectField label="You pay in" value={currency} onChange={(e) => setCurrency(e.target.value)}>
          {PAY_CURRENCIES.map((c) => (
            <option key={c.code} value={c.code}>{c.code} ({c.symbol})</option>
          ))}
        </SelectField>

        <TextArea label="Message (optional)" rows={3} maxLength={280} value={message} onChange={(e) => setMessage(e.target.value)} />

        <label className="flex cursor-pointer items-center gap-3 font-medium">
          <input type="checkbox" checked={anonymous} onChange={(e) => setAnonymous(e.target.checked)} className="size-5 accent-[#0fb08c]" />
          Send anonymously
        </label>

        {!anonymous && <TextField label="Your name (optional)" maxLength={50} hint="Shown to the person with your message." value={senderName} onChange={(e) => setSenderName(e.target.value)} />}

        {!token && <TextField label="Your email" type="email" required autoComplete="email" hint="We use it for your payment receipt." value={email} onChange={(e) => setEmail(e.target.value)} />}

        <Button type="submit" size="lg" full loading={loading}>Continue to payment</Button>
      </form>

      <aside className="lg:sticky lg:top-28 lg:self-start">
        <div className="rounded-[2.5rem] bg-pay p-6 sm:p-10">
          <Ticket payCode={currency} handle={handle} platform={platform} naira={valid ? tokens * NAIRA_PER_TOKEN : 0} message={message.trim()} from={anonymous ? "Anonymous" : senderName.trim()} />
          <p className="mt-6 text-center text-sm font-medium text-bottle/80">
            {cur?.code === "NGN" ? "You pay the naira amount at checkout." : `The exact ${cur?.code} amount shows at checkout.`}
          </p>
        </div>
      </aside>
    </section>
  );
}