import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import { Copy, SearchX } from "lucide-react";
import { apiFetch, ApiError } from "../lib/api";
import { NAIRA_PER_TOKEN, formatNaira } from "../lib/money";
import Button, { ButtonLink } from "../components/Button";
import PlatformIcon from "../components/PlatformIcon";
import StatusPanel from "../components/StatusPanel";
import type { Platform } from "../components/PlatformIcon";

interface CampaignData {
  title: string;
  story: string;
  goalTokens: number | null;
  closed: boolean;
  endsAt: string | null;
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

  if (error) return <StatusPanel tone="bad" icon={<SearchX size={40} />} title={error} actions={<ButtonLink to="/" size="lg" full>Back to home</ButtonLink>} />;
  if (!campaign) return <section className="mx-auto max-w-[70rem] px-5 pt-4 sm:px-10"><div className="h-72 animate-pulse rounded-[2rem] bg-white" aria-label="Loading" /></section>;

  const raised = campaign.raisedTokens * NAIRA_PER_TOKEN;
  const goal = campaign.goalTokens ? campaign.goalTokens * NAIRA_PER_TOKEN : null;
  const percent = goal ? Math.min(100, Math.round((raised / goal) * 100)) : 0;

  return (
    <section className="mx-auto grid max-w-[70rem] grid-cols-[minmax(0,1fr)] gap-8 px-5 pb-6 pt-4 sm:px-10 lg:grid-cols-[1.4fr_1fr] lg:gap-10">
      <div className="min-w-0">
        <p className="inline-flex items-center gap-2 font-bold text-bottle-soft"><PlatformIcon platform={campaign.handle.platform} size={16} />@{campaign.handle.username}</p>
        <h1 className="mt-2 text-[2.4rem] font-extrabold leading-[1.03] tracking-tight sm:text-5xl">{campaign.title}</h1>

        <div className="mt-7 rounded-[1.75rem] bg-white p-5 sm:p-7">
          <p className="flex items-baseline justify-between gap-3">
            <strong className="font-display text-[1.75rem] font-extrabold tracking-tight sm:text-4xl">{formatNaira(raised)}</strong>
            <span className="text-bottle-soft">{goal ? `of ${formatNaira(goal)}` : "raised so far"}</span>
          </p>
          {goal && (
            <div className="mt-4 h-3 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label="Progress toward the goal">
              <div className="h-full rounded-full bg-pay" style={{ width: `${percent}%` }} />
            </div>
          )}
          <p className="mt-3 text-bottle-soft">
            {campaign.supporterCount} {campaign.supporterCount === 1 ? "gift" : "gifts"}
            {campaign.endsAt && ` · ${campaign.closed ? "Ended" : "Ends"} ${new Date(campaign.endsAt).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos" })}`}
          </p>
          {campaign.endsAt && !campaign.closed && <p className="mt-2 text-sm text-bottle-soft">The money raised stays untouched until this date.</p>}
        </div>

        {campaign.story && (
          <div className="mt-5 rounded-[1.75rem] bg-white p-5 sm:p-7">
            <h2 className="text-2xl font-extrabold">The story</h2>
            <p className="mt-3 whitespace-pre-line text-lg leading-relaxed text-bottle/85">{campaign.story}</p>
          </div>
        )}

        <div className="mt-5 rounded-[1.75rem] bg-white p-5 sm:p-7">
          <h2 className="text-2xl font-extrabold">Supporters</h2>
          {supporters.length === 0 ? (
            <p className="mt-3 text-bottle-soft">No gifts yet. Be the first to give.</p>
          ) : (
            <ul className="mt-4 space-y-3">
              {supporters.map((s, i) => (
                <li key={i} className="rounded-2xl bg-mist px-4 py-3.5">
                  <div className="flex items-center justify-between gap-4">
                    <strong>{s.name ?? "Someone"}</strong>
                    <strong className="font-display tracking-tight">{formatNaira(s.tokens * NAIRA_PER_TOKEN)}</strong>
                  </div>
                  {s.message && <p className="mt-1 italic text-bottle-soft">“{s.message}”</p>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <aside className="min-w-0 space-y-5 lg:sticky lg:top-6 lg:self-start">
        <div className="rounded-[1.75rem] bg-white p-6 sm:p-7">
          <h2 className="text-2xl font-extrabold">{campaign.closed ? "This fundraiser has ended" : "Give a gift"}</h2>
          {campaign.closed ? (
            <p className="mt-2 text-bottle-soft">Thank you to everyone who gave.</p>
          ) : (
            <>
              <p className="mt-2 text-bottle-soft">Pay in your own currency. The gift goes to @{campaign.handle.username}.</p>
              <ButtonLink to={`/send?campaign=${encodeURIComponent(slug)}`} size="lg" full className="mt-5">Give a gift</ButtonLink>
            </>
          )}
        </div>
        <div className="rounded-[1.75rem] bg-mint p-6 text-center">
          <div className="mx-auto inline-block rounded-2xl bg-white p-4">
            <QRCodeSVG value={url} size={150} level="M" fgColor="#0b3d33" bgColor="#ffffff" marginSize={0} />
          </div>
          <p className="mt-4 font-bold">Scan or share this page</p>
          <Button variant="outline" full className="mt-3" onClick={copy}><Copy size={17} aria-hidden="true" />{copied ? "Copied" : "Copy link"}</Button>
        </div>
      </aside>
    </section>
  );
}