import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiFetch, ApiError } from "../lib/api";
import { NAIRA_PER_TOKEN, formatNaira } from "../lib/money";
import Button, { ButtonLink } from "../components/Button";

interface Item { id: string; slug: string; title: string; goalTokens: number | null; raisedTokens: number; closed: boolean }

export default function Fundraisers() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  function load() {
    apiFetch("/campaigns/mine").then((d) => setItems(d.campaigns)).catch((err) => setError(err instanceof ApiError ? err.message : "Something went wrong. Try again."));
  }
  useEffect(load, []);

  async function close(id: string) {
    if (!window.confirm("End this fundraiser? People will no longer be able to give to it.")) return;
    try {
      await apiFetch(`/campaigns/${id}/close`, { method: "POST" });
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
    }
  }

  return (
    <section className="mx-auto max-w-2xl px-6 pt-10">
      <div className="flex items-center justify-between gap-3">
         <h1 className="min-w-0 font-display text-2xl font-bold tracking-tight sm:text-3xl">Your fundraisers</h1>
        <ButtonLink to="/fundraisers/new" className="shrink-0">New</ButtonLink>
      </div>

      {error && <p className="mt-6 font-medium text-coral" role="alert">{error}</p>}
      {!error && !items && <div className="mt-6 h-24 animate-pulse rounded-3xl bg-mint" aria-label="Loading" />}

      {items && items.length === 0 && (
        <div className="mt-6 rounded-3xl bg-mint p-8 text-center">
          <p className="font-semibold">No fundraisers yet</p>
          <p className="mt-1 text-bottle-soft">Raise money for school fees, a project or anything else, with one link.</p>
          <ButtonLink to="/fundraisers/new" className="mt-6">Start a fundraiser</ButtonLink>
        </div>
      )}

      {items && items.length > 0 && (
        <ul className="mt-6 space-y-3">
          {items.map((c) => (
            <li key={c.id} className="rounded-3xl border-2 border-bottle/10 bg-white px-5 py-4">
              <div className="flex items-start justify-between gap-4">
                <Link to={`/c/${c.slug}`} className="font-display text-lg font-bold underline decoration-pay decoration-2 underline-offset-4">{c.title}</Link>
                {c.closed && <span className="shrink-0 rounded-full bg-mint px-3 py-1 text-sm font-semibold">Ended</span>}
              </div>
              <p className="mt-2 text-bottle-soft">
                {formatNaira(c.raisedTokens * NAIRA_PER_TOKEN)}{c.goalTokens ? ` of ${formatNaira(c.goalTokens * NAIRA_PER_TOKEN)}` : " raised"}
              </p>
              {!c.closed && <Button variant="ghost" className="-ml-3 mt-2" onClick={() => close(c.id)}>End fundraiser</Button>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}