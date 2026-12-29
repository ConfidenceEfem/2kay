import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiFetch, ApiError } from "../lib/api";
import { NAIRA_PER_TOKEN, formatNaira } from "../lib/money";
import Button, { ButtonLink } from "../components/Button";
import PageHeading from "../components/PageHeading";

interface Item { id: string; slug: string; title: string; goalTokens: number | null; raisedTokens: number; closed: boolean; endsAt: string | null }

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
    <section className="mx-auto max-w-[70rem] px-5 pb-6 pt-4 sm:px-10">
      <div className="flex items-end justify-between gap-4">
        <PageHeading title="Your fundraisers">Raise money for one cause. It goes to your handle.</PageHeading>
        <ButtonLink to="/fundraisers/new" className="hidden shrink-0 sm:inline-flex">New fundraiser</ButtonLink>
      </div>
      <ButtonLink to="/fundraisers/new" full className="mt-6 sm:hidden">New fundraiser</ButtonLink>

      {error && <p className="mt-6 font-semibold text-coral" role="alert">{error}</p>}
      {!error && !items && <div className="mt-8 h-40 animate-pulse rounded-[1.75rem] bg-white" aria-label="Loading" />}

      {items && items.length === 0 && (
        <div className="mt-8 rounded-[1.75rem] bg-white p-8 text-center sm:p-12">
          <p className="text-xl font-extrabold">No fundraisers yet</p>
          <p className="mx-auto mt-2 max-w-md text-bottle-soft">Raise money for school fees, a project or anything else, with one link.</p>
          <ButtonLink to="/fundraisers/new" className="mt-6">Start a fundraiser</ButtonLink>
        </div>
      )}

      {items && items.length > 0 && (
        <ul className="mt-8 grid gap-5 md:grid-cols-2">
          {items.map((c) => {
            const raised = c.raisedTokens * NAIRA_PER_TOKEN;
            const goal = c.goalTokens ? c.goalTokens * NAIRA_PER_TOKEN : null;
            const percent = goal ? Math.min(100, Math.round((raised / goal) * 100)) : 0;
            return (
              <li key={c.id} className="rounded-[1.75rem] bg-white p-6 sm:p-7">
                <div className="flex items-start justify-between gap-3">
                  <h2 className="text-2xl font-extrabold leading-tight">{c.title}</h2>
                  <span className={`shrink-0 rounded-full px-3 py-1 text-sm font-bold ${c.closed ? "bg-[#ededed] text-[#444]" : "bg-mint"}`}>{c.closed ? "Ended" : "Active"}</span>
                </div>
                {c.endsAt && (
                  <p className="mt-2 text-sm text-bottle-soft">
                    {c.closed ? "Ended" : "Ends"} {new Date(c.endsAt).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos" })}
                    {!c.closed && ". You can withdraw the money after that."}
                  </p>
                )}
                <p className="mt-5 flex items-baseline justify-between gap-3">
                  <strong className="font-display text-2xl font-extrabold tracking-tight">{formatNaira(raised)}</strong>
                  <span className="text-bottle-soft">{goal ? `of ${formatNaira(goal)}` : "raised"}</span>
                </p>
                {goal && (
                  <div className="mt-3 h-3 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label="Progress toward the goal">
                    <div className="h-full rounded-full bg-pay" style={{ width: `${percent}%` }} />
                  </div>
                )}
                <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-3">
                  <Link to={`/c/${c.slug}`} className="font-bold underline decoration-pay decoration-[3px] underline-offset-[6px] hover:decoration-bottle">View page</Link>
                  {!c.closed && <Button variant="ghost" className="!text-coral !decoration-coral" onClick={() => close(c.id)}>End fundraiser</Button>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}