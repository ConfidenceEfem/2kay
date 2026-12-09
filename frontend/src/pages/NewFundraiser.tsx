import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { apiFetch, ApiError } from "../lib/api";
import { MAX_TOKENS, NAIRA_PER_TOKEN, formatNaira } from "../lib/money";
import Button, { ButtonLink } from "../components/Button";
import { FormError, SelectField, TextArea, TextField } from "../components/Field";

interface Identity { id: string; username: string; platform: string }

export default function NewFundraiser() {
  const navigate = useNavigate();
  const [identities, setIdentities] = useState<Identity[] | null>(null);
  const [identityId, setIdentityId] = useState("");
  const [title, setTitle] = useState("");
  const [story, setStory] = useState("");
  const [goal, setGoal] = useState("");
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
        body: JSON.stringify({ identityId, title, story, ...(goalTokens ? { goalTokens } : {}) }),
      });
      navigate(`/c/${d.campaign.slug}`, { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
      setLoading(false);
    }
  }

  if (!identities) return <section className="mx-auto max-w-xl px-6 pt-12"><div className="h-48 animate-pulse rounded-3xl bg-mint" aria-label="Loading" /></section>;

  if (identities.length === 0) {
    return (
      <section className="mx-auto max-w-lg px-6 py-20 text-center">
        <h1 className="font-display text-3xl font-bold tracking-tight">Claim a handle first</h1>
        <p className="mt-3 text-bottle-soft">A fundraiser pays into a handle you've claimed, so only you can collect the money.</p>
        <ButtonLink to="/claim" size="lg" full className="mt-8">Claim a handle</ButtonLink>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-xl px-6 pt-10">
      <h1 className="font-display text-3xl font-bold tracking-tight">Start a fundraiser</h1>
      <p className="mt-2 text-bottle-soft">Tell people what you're raising for. Gifts go straight to your handle's balance.</p>
      <form onSubmit={submit} className="mt-8 space-y-6">
        {error && <FormError>{error}</FormError>}
        <SelectField label="Money goes to" value={identityId} onChange={(e) => setIdentityId(e.target.value)}>
          {identities.map((i) => <option key={i.id} value={i.id}>@{i.username} ({i.platform === "X" ? "X" : i.platform === "TIKTOK" ? "TikTok" : "Telegram"})</option>)}
        </SelectField>
        <TextField label="Title" required minLength={3} maxLength={80} placeholder="My final-year school fees" value={title} onChange={(e) => setTitle(e.target.value)} />
        <TextArea label="Your story" rows={6} maxLength={1000} hint="Why you're raising this and what the money is for." value={story} onChange={(e) => setStory(e.target.value)} />
        <TextField label="Goal in tokens (optional)" type="number" inputMode="numeric" min={1} max={100000} value={goal} onChange={(e) => setGoal(e.target.value)} hint={goalTokens ? `${formatNaira(goalTokens * NAIRA_PER_TOKEN)}. One token is ${formatNaira(NAIRA_PER_TOKEN)}. Single gifts max out at ${MAX_TOKENS} tokens.` : "Leave empty for no goal."} />
        <Button type="submit" size="lg" full loading={loading}>Create fundraiser</Button>
      </form>
    </section>
  );
}