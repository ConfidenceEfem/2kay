import { useEffect, useState } from "react";
import { Gift } from "lucide-react";
import { apiFetch, ApiError } from "../lib/api";
import { formatNaira } from "../lib/money";
import { ButtonLink } from "../components/Button";
import PlatformIcon,  { slugOf }  from "../components/PlatformIcon";
import type { Platform } from "../components/PlatformIcon";
import { Link } from "react-router-dom"

interface Identity {
  id: string;
  platform: Platform;
  username: string;
  balanceKobo: number;
}

interface Overview {
  identities: Identity[];
  totalKobo: number;
}

export default function Dashboard() {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch("/identities")
      .then((d) => setData(d))
      .catch((err) => setError(err instanceof ApiError ? err.message : "Something went wrong. Try again."));
  }, []);

  return (
    <section className="mx-auto max-w-4xl px-6 pt-10">
      <div className="rounded-[2.5rem] bg-pay p-8 sm:p-12">
        <p className="font-semibold text-bottle/80">Your balance</p>
        <p className="mt-2 font-display text-5xl font-extrabold tracking-tight sm:text-6xl">{data ? formatNaira(data.totalKobo / 100) : "₦-"}</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <ButtonLink to="/withdraw" variant="dark">Withdraw</ButtonLink>
          <ButtonLink to="/claim" variant="outline">Claim a handle</ButtonLink>
          <ButtonLink to="/verify" variant="ghost">Verify identity</ButtonLink>
          <ButtonLink to="/pin" variant="ghost">Withdrawal PIN</ButtonLink>
          <ButtonLink to="/fundraisers" variant="ghost">Fundraisers</ButtonLink>
          <ButtonLink to="/send/bulk" variant="ghost">Send to many</ButtonLink>
          <ButtonLink to="/history" variant="ghost">Gift history</ButtonLink>
        </div>
      </div>

      <h2 className="mt-14 font-display text-2xl font-bold">Your handles</h2>

      {error && <p className="mt-4 font-medium text-coral" role="alert">{error}</p>}

      {!error && !data && <div className="mt-6 h-24 animate-pulse rounded-3xl bg-mint" aria-label="Loading" />}

      {data && data.identities.length === 0 && (
        <div className="mt-6 rounded-3xl bg-mint p-8 text-center">
          <Gift className="mx-auto text-pay-deep" size={32} aria-hidden="true" />
          <p className="mt-3 font-semibold">No handles claimed yet</p>
          <p className="mt-1 text-bottle-soft">Claim a handle to collect gifts sent to it.</p>
          <ButtonLink to="/claim" className="mt-6">Claim a handle</ButtonLink>
        </div>
      )}

      {data && data.identities.length > 0 && (
        <ul className="mt-6 space-y-3">
          {data.identities.map((i) => (
            <li key={i.id} className="flex items-center justify-between gap-4 rounded-3xl border-2 border-bottle/10 bg-white px-5 py-4">
              <span className="flex min-w-0 items-center gap-3 font-semibold">
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-pay-soft"><PlatformIcon platform={i.platform} size={18} /></span>
                <span className="truncate">@{i.username}</span>
              </span>
                           <span className="flex shrink-0 items-center gap-4">
                <Link to={`/share/${slugOf(i.platform)}/${i.username}`} className="text-sm font-semibold underline decoration-pay decoration-2 underline-offset-4">Share link</Link>
                <span className="font-display text-lg font-bold">{formatNaira(i.balanceKobo / 100)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}