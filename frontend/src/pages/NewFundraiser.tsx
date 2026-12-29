import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { HandCoins } from "lucide-react";
import { apiFetch, ApiError } from "../lib/api";
import { MAX_TOKENS, NAIRA_PER_TOKEN, formatNaira } from "../lib/money";
import Button, { ButtonLink } from "../components/Button";
import { FormError, SelectField, TextArea, TextField } from "../components/Field";
import PageHeading from "../components/PageHeading";
import StatusPanel from "../components/StatusPanel";

interface Identity { id: string; username: string; platform: string }

// Dates as Nigerian time (UTC+1): the earliest end date is tomorrow, the latest is 90 days out
const nigeriaDate = (daysAhead: number) => new Date(Date.now() + 60 * 60 * 1000 + daysAhead * 86_400_000).toISOString().slice(0, 10);
const MIN_END = () => nigeriaDate(1);
const MAX_END = () => nigeriaDate(90);

export default function NewFundraiser() {
  const navigate = useNavigate();
  const [identities, setIdentities] = useState<Identity[] | null>(null);
  const [identityId, setIdentityId] = useState("");
  const [title, setTitle] = useState("");
  const [story, setStory] = useState("");
  const [goal, setGoal] = useState("");
  const [endDate, setEndDate] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    apiFetch("/identities")
      .then((d) => {
        setIdentities(d.identities);
        setIdentityId(d.identities[0]?.id ?? "");
      })
      .catch(() => setIdentities([]));
  }, []);

  const goalTokens = goal ? Number(goal) : undefined;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const d = await apiFetch("/campaigns", {
        method: "POST",
        body: JSON.stringify({ identityId, title, story, endDate, ...(goalTokens ? { goalTokens } : {}) }),
      });
      navigate(`/c/${d.campaign.slug}`, { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
      setLoading(false);
    }
  }

  if (!identities) return <section className="mx-auto max-w-[70rem] px-5 pt-4 sm:px-10"><div className="h-60 animate-pulse rounded-[2rem] bg-white" aria-label="Loading" /></section>;

  if (identities.length === 0) {
    return (
      <StatusPanel tone="wait" icon={<HandCoins size={40} />} title="Claim a handle first" actions={<ButtonLink to="/claim" size="lg" full>Claim a handle</ButtonLink>}>
        A fundraiser pays into a handle you've claimed, so only you can collect the money.
      </StatusPanel>
    );
  }

  return (
    <section className="mx-auto max-w-[70rem] px-5 pb-6 pt-4 sm:px-10">
      <PageHeading title="New fundraiser">Tell people what you are raising for.</PageHeading>
      <div className="mt-8 grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[1.4fr_1fr]">
        <form onSubmit={submit} className="space-y-6 rounded-[2rem] bg-white p-5 sm:p-9">
          {error && <FormError>{error}</FormError>}
          <TextField label="Title" required minLength={3} maxLength={80} placeholder="My final-year school fees" value={title} onChange={(e) => setTitle(e.target.value)} />
          <TextArea label="Your story" rows={6} maxLength={1000} hint="Why you're raising this and what the money is for. Supporters read this." value={story} onChange={(e) => setStory(e.target.value)} />
          <TextField label="Goal in tokens (optional)" type="number" inputMode="numeric" min={1} max={100000} value={goal} onChange={(e) => setGoal(e.target.value)} hint={goalTokens ? `${formatNaira(goalTokens * NAIRA_PER_TOKEN)}. One token is ${formatNaira(NAIRA_PER_TOKEN)}. Single gifts max out at ${MAX_TOKENS} tokens.` : "Leave empty for no goal."} />
          <TextField label="Last day to give" type="date" required min={MIN_END()} max={MAX_END()} value={endDate} onChange={(e) => setEndDate(e.target.value)} hint="Up to 90 days from now. The money raised is held until the end of this day, then you can withdraw it." />
          <SelectField label="Money goes to" value={identityId} onChange={(e) => setIdentityId(e.target.value)}>
            {identities.map((i) => <option key={i.id} value={i.id}>@{i.username} ({i.platform === "X" ? "X" : i.platform === "TIKTOK" ? "TikTok" : "Telegram"})</option>)}
          </SelectField>
          <Button type="submit" size="lg" full loading={loading}>Start fundraiser</Button>
        </form>
        <aside className="rounded-[1.75rem] bg-night p-6 text-white sm:p-7">
          <h2 className="text-xl font-extrabold">How it works</h2>
          <p className="mt-2 text-white/75">Your fundraiser gets its own page, link and QR code. Gifts go straight to your handle's balance, and supporters see the running total.</p>
          <p className="mt-3 text-white/75">Supporters can trust it: the money raised stays in your balance, untouched, until the last day you choose. Ending early stops new gifts, but it doesn't release the money.</p>
        </aside>
      </div>
    </section>
  );
}