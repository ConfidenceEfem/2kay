import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CheckCircle2, Clock, Copy, XCircle } from "lucide-react";
import { apiFetch } from "../lib/api";
import { formatNaira } from "../lib/money";
import Button, { ButtonLink } from "../components/Button";

interface GiftInfo {
  status: string;
  amountKobo: number;
  tokens: number;
  recipient: { platform: string; username: string };
}

const MAX_TRIES = 20;

export default function GiftComplete() {
  const [params] = useSearchParams();
  const reference = params.get("reference") ?? params.get("ref") ?? params.get("tx_ref");
  const [gift, setGift] = useState<GiftInfo | null>(null);
  const [tries, setTries] = useState(0);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);

  const status = gift?.status;
  const done = status === "FUNDED" || status === "FAILED" || status === "CLAIMED";

  useEffect(() => {
    if (!reference || done || tries >= MAX_TRIES) return;
    const t = window.setTimeout(async () => {
      try {
        const data = await apiFetch(`/gifts/${encodeURIComponent(reference)}`);
        setGift(data.gift);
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

  let icon = <Clock size={40} aria-hidden="true" />;
  let title = "Confirming your payment";
  let body = "This usually takes a few seconds.";

  if (!reference) {
    icon = <XCircle size={40} className="text-bottle" aria-hidden="true" />;
    title = "We can't find this payment";
    body = "Open the link from your payment receipt, or start a new gift.";
  } else if (status === "FUNDED" || status === "CLAIMED") {
    icon = <CheckCircle2 size={40} className="text-bottle" aria-hidden="true" />;
    title = "Your gift is on its way";
    body = gift ? `@${gift.recipient.username} has ${formatNaira(gift.amountKobo / 100)} waiting. Let them know so they can claim it.` : "";
  } else if (status === "FAILED") {
    icon = <XCircle size={40} className="text-bottle" aria-hidden="true" />;
    title = "The payment didn't go through";
    body = "You haven't been charged for this gift. Try again to send it.";
  } else if (tries >= MAX_TRIES || failed) {
    title = "Still waiting on the payment";
    body = "Your bank may be slow. Check back in a few minutes; if you were charged, the gift will appear.";
  }

  const funded = status === "FUNDED" || status === "CLAIMED";

  return (
    <section className="mx-auto max-w-xl px-5 pb-10 pt-6 text-center sm:px-6 sm:pt-12">
      <div className="mx-auto grid size-20 place-items-center rounded-full bg-pay">{icon}</div>
      <h1 className="mt-6 text-[2.2rem] font-extrabold leading-[1.05] tracking-tight sm:text-5xl">{title}</h1>
      <p className="mt-4 text-lg text-bottle-soft">{body}</p>

      {funded && gift && (
        <dl className="mt-8 space-y-3 rounded-[1.75rem] bg-white p-6 text-left">
          <div className="flex justify-between gap-4"><dt className="text-bottle-soft">To</dt><dd className="font-bold">@{gift.recipient.username}</dd></div>
          <div className="flex justify-between gap-4"><dt className="text-bottle-soft">Amount</dt><dd className="font-display font-extrabold tracking-tight">{formatNaira(gift.amountKobo / 100)}</dd></div>
          <div className="flex justify-between gap-4 border-t-2 border-dotted border-line pt-3"><dt className="text-bottle-soft">Status</dt><dd className="inline-flex items-center gap-2 font-bold"><span className="size-2 rounded-full bg-marigold" />Waiting to be claimed</dd></div>
        </dl>
      )}

      <div className="mt-8 flex flex-col gap-3">
        {funded && (
          <Button size="lg" full onClick={copy}>
            <Copy size={18} aria-hidden="true" />
            {copied ? "Copied" : "Copy a note to send them"}
          </Button>
        )}
        <ButtonLink to="/send" variant={funded ? "outline" : "primary"} size="lg" full>Send another gift</ButtonLink>
        {funded && <ButtonLink to="/login" variant="ghost" className="mx-auto mt-3">Log in to see your gifts</ButtonLink>}
      </div>
    </section>
  );
}