import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Gift, ShieldCheck } from "lucide-react";
import { apiFetch, ApiError } from "../lib/api";
import { formatNaira } from "../lib/money";
import { ButtonLink } from "../components/Button";
import PageHeading from "../components/PageHeading";
import PlatformIcon, { slugOf } from "../components/PlatformIcon";
import type { Platform } from "../components/PlatformIcon";

interface Identity { id: string; platform: Platform; username: string; balanceKobo: number }
interface Overview { identities: Identity[]; totalKobo: number }
interface Limits { sendPerGiftKobo: number; sendWindowKobo: number; withdrawDailyKobo: number; withdrawWindowKobo: number }
interface Usage { withdrawnTodayKobo: number; withdrawn30dKobo: number; sent30dKobo: number }
interface Kyc { verified: boolean; ninVerified: boolean; tier: string; limits: Limits; nextLimits: Limits | null; usage?: Usage }
interface ReceivedGift { id: string; amountKobo: number; from: string | null; fundedAt: string | null; recipient: { platform: Platform; username: string } }

// One line of a limit: how much is used, with a bar that turns amber near the cap
function UsageBar({ label, used, cap }: { label: string; used: number; cap: number }) {
  const pct = cap > 0 ? Math.min(100, Math.round((used / cap) * 100)) : 0;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-[0.95rem]">
        <span className="font-bold">{label}</span>
        <span className="text-bottle-soft">{formatNaira(used / 100)} of {formatNaira(cap / 100)}</span>
      </div>
      <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-mist" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
        <div className={`h-full rounded-full ${pct >= 90 ? "bg-marigold" : "bg-pay"}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
};
const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-NG", { day: "numeric", month: "short" }) : "");
const quiet = "text-[0.95rem] font-bold underline decoration-pay decoration-[3px] underline-offset-[6px] hover:decoration-bottle";

export default function Dashboard() {
  const [data, setData] = useState<Overview | null>(null);
  const [gifts, setGifts] = useState<ReceivedGift[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [kyc, setKyc] = useState<Kyc | null>(null);

  useEffect(() => {
    apiFetch("/identities")
      .then((d) => setData(d))
      .catch((err) => setError(err instanceof ApiError ? err.message : "Something went wrong. Try again."));
    apiFetch("/kyc").then(setKyc).catch(() => setKyc(null)); // the card simply stays away if this fails
    apiFetch("/gifts/received").then((d) => setGifts(d.gifts)).catch(() => setGifts([]));
  }, []);

  const received = gifts?.reduce((sum, g) => sum + g.amountKobo, 0) ?? 0;

  return (
    <section className="mx-auto max-w-[70rem] px-5 pb-6 pt-4 sm:px-10">
      <PageHeading title={greeting()}>Here is what is waiting on your handles.</PageHeading>

      <div className="mt-8 grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <div className="rounded-[2rem] bg-night p-6 text-white sm:p-9">
          <p className="text-[0.95rem] text-white/70">Available to withdraw</p>
          <p className="mt-2 font-display text-[2.6rem] font-extrabold leading-tight tracking-tight sm:text-6xl">{data ? formatNaira(data.totalKobo / 100) : "₦-"}</p>
          <div className="mt-7 flex flex-col gap-3 sm:flex-row">
            <ButtonLink to="/withdraw" variant="accent" size="lg">Withdraw</ButtonLink>
            <ButtonLink to="/share" size="lg" className="border-2 border-white/80 bg-transparent hover:bg-white hover:text-bottle">Get a gift link</ButtonLink>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-5 lg:grid-cols-1">
          <div className="rounded-[1.75rem] bg-white p-5 sm:p-6">
            <p className="text-[0.95rem] text-bottle-soft">Received</p>
            <p className="mt-1 font-display text-xl font-extrabold tracking-tight sm:text-3xl">{gifts ? formatNaira(received / 100) : "₦-"}</p>
          </div>
          <div className="rounded-[1.75rem] bg-white p-5 sm:p-6">
            <p className="text-[0.95rem] text-bottle-soft">Gifts received</p>
            <p className="mt-1 font-display text-xl font-extrabold tracking-tight sm:text-3xl">{gifts ? gifts.length : "-"}</p>
          </div>
        </div>
      </div>

      {kyc && (
        <div className="mt-5 flex flex-col gap-4 rounded-[1.75rem] bg-white p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="flex items-start gap-4">
            <span className="grid size-12 shrink-0 place-items-center rounded-full bg-mint text-bottle" aria-hidden="true"><ShieldCheck size={24} /></span>
            <div>
              <p className="text-lg font-extrabold">
                {!kyc.verified ? "Verify your BVN to withdraw" : kyc.ninVerified ? "Fully verified" : "BVN verified"}
              </p>
              <p className="mt-1 text-bottle-soft">
                {!kyc.verified
                  ? `Once verified you can withdraw up to ${formatNaira((kyc.nextLimits?.withdrawDailyKobo ?? 0) / 100)} a day.`
                  : kyc.ninVerified
                    ? `You can withdraw up to ${formatNaira(kyc.limits.withdrawDailyKobo / 100)} a day.`
                    : `You can withdraw up to ${formatNaira(kyc.limits.withdrawDailyKobo / 100)} a day. Add your NIN to raise it to ${formatNaira((kyc.nextLimits?.withdrawDailyKobo ?? 0) / 100)}.`}
              </p>
            </div>
          </div>
          {!kyc.ninVerified && <ButtonLink to="/verify" variant="outline" className="shrink-0">{kyc.verified ? "Raise my limits" : "Verify now"}</ButtonLink>}
        </div>
      )}

      {kyc?.usage && (
        <div className="mt-5 rounded-[1.75rem] bg-white p-5 sm:p-6">
          <p className="text-lg font-extrabold">Your limits</p>
          <div className="mt-4 grid gap-5 sm:grid-cols-3">
            {kyc.verified && <UsageBar label="Withdrawn today" used={kyc.usage.withdrawnTodayKobo} cap={kyc.limits.withdrawDailyKobo} />}
            {kyc.verified && <UsageBar label="Withdrawn in 30 days" used={kyc.usage.withdrawn30dKobo} cap={kyc.limits.withdrawWindowKobo} />}
            <UsageBar label="Sent in 30 days" used={kyc.usage.sent30dKobo} cap={kyc.limits.sendWindowKobo} />
          </div>
          {!kyc.ninVerified && <p className="mt-4 text-sm text-bottle-soft">Need more room? <Link to="/verify" className="font-bold text-bottle underline decoration-pay decoration-[3px] underline-offset-[6px]">Verify to raise your limits</Link>.</p>}
        </div>
      )}

      {error && <p className="mt-8 font-semibold text-coral" role="alert">{error}</p>}

      <div className="mt-5 grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-2">
        <section className="rounded-[1.75rem] bg-white p-5 sm:p-7">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-2xl font-extrabold">Your handles</h2>
            <Link to="/claim" className={quiet}>Claim another</Link>
          </div>
          {!error && !data && <div className="mt-5 h-20 animate-pulse rounded-2xl bg-mist" aria-label="Loading" />}
          {data && data.identities.length === 0 && (
            <div className="mt-5 rounded-2xl bg-mist p-7 text-center">
              <Gift className="mx-auto text-bottle" size={30} aria-hidden="true" />
              <p className="mt-3 text-lg font-bold">No handles claimed yet</p>
              <p className="mt-1 text-bottle-soft">Claim a handle to collect gifts sent to it.</p>
              <ButtonLink to="/claim" className="mt-5">Claim a handle</ButtonLink>
            </div>
          )}
          {data && data.identities.length > 0 && (
            <ul className="mt-5 space-y-3">
              {data.identities.map((i) => (
                <li key={i.id} className="flex items-center gap-3 rounded-2xl bg-mist px-4 py-3.5">
                  <span className="min-w-0 flex-1 leading-tight">
                    <strong className="block truncate">@{i.username}</strong>
                    <span className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-mint px-2.5 py-0.5 text-xs font-bold"><PlatformIcon platform={i.platform} size={12} />{i.platform === "X" ? "X" : i.platform.charAt(0) + i.platform.slice(1).toLowerCase()}</span>
                  </span>
                  <span className="text-right">
                    <strong className="block font-display tracking-tight">{formatNaira(i.balanceKobo / 100)}</strong>
                    <Link to={`/share/${slugOf(i.platform)}/${i.username}`} className="mt-1 inline-block text-sm font-bold underline decoration-pay decoration-[3px] underline-offset-4">Share link</Link>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-[1.75rem] bg-white p-5 sm:p-7">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-2xl font-extrabold">Recent gifts</h2>
            <Link to="/history" className={quiet}>See all</Link>
          </div>
          {!gifts && <div className="mt-5 h-20 animate-pulse rounded-2xl bg-mist" aria-label="Loading" />}
          {gifts && gifts.length === 0 && <p className="mt-5 rounded-2xl bg-mist p-6 text-bottle-soft">Gifts sent to your handles will show up here.</p>}
          {gifts && gifts.length > 0 && (
            <ul className="mt-5 space-y-3">
              {gifts.slice(0, 3).map((g) => (
                <li key={g.id} className="flex items-center gap-3 rounded-2xl bg-mist px-4 py-3">
                  <span className="grid size-11 shrink-0 place-items-center rounded-full bg-bottle font-extrabold text-white">{(g.from ?? "A").charAt(0).toUpperCase()}</span>
                  <span className="min-w-0 flex-1 leading-tight">
                    <strong className="block truncate">{g.from ?? "Anonymous"}</strong>
                    <span className="text-sm text-bottle-soft">To @{g.recipient.username} · {date(g.fundedAt)}</span>
                  </span>
                  <strong className="font-display tracking-tight">{formatNaira(g.amountKobo / 100)}</strong>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </section>
  );
}