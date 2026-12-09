import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CheckCircle2, Clock, Copy, XCircle } from "lucide-react";
import { apiFetch } from "../lib/api";
import { formatNaira } from "../lib/money";
import Button, { ButtonLink } from "../components/Button";
import PlatformIcon from "../components/PlatformIcon";
import type { Platform } from "../components/PlatformIcon";

interface BatchInfo {
  status: string;
  totalKobo: number;
  gifts: { tokens: number; amountKobo: number; recipient: { platform: Platform; username: string } }[];
}

const MAX_TRIES = 20;

export default function BulkComplete() {
  const [params] = useSearchParams();
  const reference = params.get("reference") ?? params.get("ref");
  const [batch, setBatch] = useState<BatchInfo | null>(null);
  const [tries, setTries] = useState(0);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);

  const status = batch?.status;
  const done = status === "FUNDED" || status === "FAILED";

  useEffect(() => {
    if (!reference || done || tries >= MAX_TRIES) return;
    const t = window.setTimeout(async () => {
      try {
        const data = await apiFetch(`/gifts/bulk/${encodeURIComponent(reference)}`);
        setBatch(data.batch);
      } catch {
        setFailed(true);
      }
      setTries((n) => n + 1);
    }, tries === 0 ? 0 : 3000);
    return () => window.clearTimeout(t);
  }, [reference, done, tries]);

  async function copy() {
    const text = `I just sent you a gift on 2kay! Claim it at ${window.location.origin}/claim`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      // clipboard blocked
    }
  }

  let icon = <Clock size={44} />;
  let title = "Confirming your payment";
  let body = "This usually takes a few seconds.";
  const funded = status === "FUNDED";

  if (!reference) {
    icon = <XCircle size={44} className="text-coral" />;
    title = "We can't find this payment";
    body = "Open the link from your payment receipt, or start a new bulk gift.";
  } else if (funded && batch) {
    icon = <CheckCircle2 size={44} className="text-pay-deep" />;
    title = "Your gifts are on their way";
    body = `${formatNaira(batch.totalKobo / 100)} went to ${batch.gifts.length} ${batch.gifts.length === 1 ? "person" : "people"}. Let them know so they can claim it.`;
  } else if (status === "FAILED") {
    icon = <XCircle size={44} className="text-coral" />;
    title = "The payment didn't go through";
    body = "You haven't been charged for these gifts. Try again to send them.";
  } else if (tries >= MAX_TRIES || failed) {
    title = "Still waiting on the payment";
    body = "Your bank may be slow. Check back in a few minutes; if you were charged, the gifts will appear.";
  }

  return (
    <section className="mx-auto max-w-lg px-6 py-20 text-center">
      <div className="mx-auto grid size-20 place-items-center rounded-full bg-pay-soft">{icon}</div>
      <h1 className="mt-6 font-display text-3xl font-bold tracking-tight">{title}</h1>
      <p className="mt-3 text-bottle-soft">{body}</p>

      {funded && batch && (
        <ul className="mt-8 space-y-2 text-left">
          {batch.gifts.map((g) => (
            <li key={`${g.recipient.platform}:${g.recipient.username}`} className="flex items-center justify-between gap-4 rounded-3xl border-2 border-bottle/10 bg-white px-5 py-3">
              <span className="flex min-w-0 items-center gap-2 font-semibold">
                <PlatformIcon platform={g.recipient.platform} size={16} />
                <span className="truncate">@{g.recipient.username}</span>
              </span>
              <span className="font-display font-bold">{formatNaira(g.amountKobo / 100)}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-8 flex flex-col gap-3">
        {funded && (
          <Button variant="dark" size="lg" full onClick={copy}>
            <Copy size={18} />
            {copied ? "Copied" : "Copy a note to send them"}
          </Button>
        )}
        <ButtonLink to="/send/bulk" variant={funded ? "outline" : "primary"} size="lg" full>Send to more people</ButtonLink>
      </div>
    </section>
  );
}