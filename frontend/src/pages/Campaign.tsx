import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import { Copy } from "lucide-react";
import { apiFetch, ApiError } from "../lib/api";
import { NAIRA_PER_TOKEN, formatNaira } from "../lib/money";
import Button, { ButtonLink } from "../components/Button";
import PlatformIcon from "../components/PlatformIcon";
import type { Platform } from "../components/PlatformIcon";

interface CampaignData {
  title: string;
  story: string;
  goalTokens: number | null;
  closed: boolean;
  raisedTokens: number;
  supporterCount: number;
  handle: { platform: Platform; username: string };
}
interface Supporter { name: string | null; tokens: number; message: string | null; fundedAt: string }

export default function Campaign() {
  const { slug = "" } = useParams();
  const [campaign, setCampaign] = useState<CampaignData | null>(null);
  const [supporters, setSupporters] = useState<Supporter[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    apiFetch(`/campaigns/${encodeURIComponent(slug)}`)
      .then((d) => {
        setCampaign(d.campaign);
        setSupporters(d.supporters);
      })
      .catch((err) => setError(err instanceof ApiError && err.status === 404 ? "This fundraiser doesn't exist." : "We couldn't load this fundraiser. Try again."));
  }, [slug]);

  const url = `${window.location.origin}/c/${slug}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      // clipboard blocked: the link is shown on the page
    }
  }

  if (error) return <section className="mx-auto max-w-xl px-6 py-24 text-center"><h1 className="font-display text-2xl font-bold">{error}</h1><ButtonLink to="/" className="mt-8">Back to home</ButtonLink></section>;
  if (!campaign) return <section className="mx-auto max-w-3xl px-6 pt-12"><div className="h-64 animate-pulse rounded-3xl bg-mint" aria-label="Loading" /></section>;

  const raised = campaign.raisedTokens * NAIRA_PER_TOKEN;
  const goal = campaign.goalTokens ? campaign.goalTokens * NAIRA_PER_TOKEN : null;
  const percent = goal ? Math.min(100, Math.round((raised / goal) * 100)) : 0;

  return (
    <section className="mx-auto grid max-w-5xl gap-10 px-6 pt-10 lg:grid-cols-[1.2fr_0.8fr] lg:pt-14">
      <div>
        <p className="inline-flex items-center gap-2 font-semibold text-bottle-soft"><PlatformIcon platform={campaign.handle.platform} size={16} />@{campaign.handle.username}</p>
        <h1 className="mt-2 font-display text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl">{campaign.title}</h1>
        {campaign.story && <p className="mt-5 whitespace-pre-line text-lg leading-relaxed text-bottle/85">{campaign.story}</p>}

        <h2 className="mt-12 font-display text-xl font-bold">Recent supporters</h2>
        {supporters.length === 0 ? (
          <p className="mt-3 text-bottle-soft">No gifts yet. Be the first to give.</p>
        ) : (
          <ul className="mt-4 space-y-3">
            {supporters.map((s, i) => (
              <li key={i} className="rounded-3xl border-2 border-bottle/10 bg-white px-5 py-4">
                <div className="flex items-center justify-between gap-4">
                  <span className="font-semibold">{s.name ?? "Someone"}</span>
                  <span className="font-display font-bold">{formatNaira(s.tokens * NAIRA_PER_TOKEN)}</span>
                </div>
                {s.message && <p className="mt-2 italic text-bottle-soft">“{s.message}”</p>}
              </li>
            ))}
          </ul>
        )}
      </div>

      <aside className="space-y-6 lg:sticky lg:top-28 lg:self-start">
        <div className="rounded-[2.5rem] bg-pay p-7 sm:p-9">
          <p className="font-display text-4xl font-extrabold tracking-tight">{formatNaira(raised)}</p>
          <p className="mt-1 font-semibold text-bottle/80">{goal ? `raised of ${formatNaira(goal)}` : "raised so far"}</p>
          {goal && (
            <div className="mt-5 h-3 overflow-hidden rounded-full bg-bottle/15" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label="Progress toward the goal">
              <div className="h-full rounded-full bg-bottle" style={{ width: `${percent}%` }} />
            </div>
          )}
          <p className="mt-3 text-sm font-semibold text-bottle/80">{campaign.supporterCount} {campaign.supporterCount === 1 ? "gift" : "gifts"}</p>
          {campaign.closed ? (
            <p className="mt-6 rounded-2xl bg-white/60 px-4 py-3 font-semibold">This fundraiser has ended.</p>
          ) : (
            <ButtonLink to={`/send?campaign=${encodeURIComponent(slug)}`} variant="dark" size="lg" full className="mt-6">Give a gift</ButtonLink>
          )}
        </div>

        <div className="rounded-[2rem] bg-mint p-6 text-center">
          <div className="mx-auto inline-block rounded-2xl bg-white p-4">
            <QRCodeSVG value={url} size={150} level="M" fgColor="#0b3d33" bgColor="#ffffff" marginSize={0} />
          </div>
          <p className="mt-4 text-sm font-semibold text-bottle-soft">Scan or share this page</p>
          <Button variant="outline" full className="mt-3" onClick={copy}><Copy size={17} />{copied ? "Copied" : "Copy link"}</Button>
        </div>
      </aside>
    </section>
  );
}