import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { BadgeCheck, Check } from "lucide-react";
import { apiFetch, ApiError } from "../lib/api";
import { formatNaira } from "../lib/money";
import Button, { ButtonLink } from "../components/Button";
import { FormError, TextField } from "../components/Field";
import PageHeading from "../components/PageHeading";
import SelfieCapture from "../components/SelfieCapture"
import StatusPanel from "../components/StatusPanel";

interface Limits { sendPerGiftKobo: number; sendWindowKobo: number; withdrawDailyKobo: number; withdrawWindowKobo: number }
interface KycStatus { verified: boolean; fullName?: string; ninVerified: boolean; limits: Limits; nextLimits: Limits | null }

const naira = (kobo: number) => formatNaira(kobo / 100);

const NIN_FAILURES: Record<string, string> = {
  DETAILS_MISMATCH: "We couldn't match those details to a NIN record. Check your names and date of birth, as they appear on your NIN.",
  SELFIE_MISMATCH: "Your selfie didn't match the photo on your NIN record. Retake it in good light, facing the camera.",
  BVN_MISMATCH: "The name on this NIN doesn't match the name on your BVN. Use your own NIN.",
};

export default function Verify() {
  const [kyc, setKyc] = useState<KycStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const [loadingKey, setLoadingKey] = useState(0);

  useEffect(() => {
    apiFetch("/kyc").then(setKyc).catch(() => setFailed(true));
  }, [loadingKey]);

  if (failed) {
    return (
      <StatusPanel tone="bad" icon={<BadgeCheck size={40} />} title="We couldn't load this page" actions={<Button size="lg" full onClick={() => { setFailed(false); setLoadingKey((k) => k + 1); }}>Try again</Button>}>
        The server may be waking up. Wait a few seconds and try again.
      </StatusPanel>
    );
  }

  if (!kyc) return <section className="mx-auto max-w-[70rem] px-5 pt-4 sm:px-10"><div className="h-60 animate-pulse rounded-[2rem] bg-white" aria-label="Loading" /></section>;

  if (!kyc.verified) return <BvnStep onDone={() => setLoadingKey((k) => k + 1)} next={kyc.nextLimits} />;

  if (kyc.ninVerified) {
    return (
      <StatusPanel icon={<BadgeCheck size={40} />} title="You're fully verified" actions={<ButtonLink to="/withdraw" size="lg" full>Withdraw money</ButtonLink>}>
        Verified as {kyc.fullName}. You can withdraw up to {naira(kyc.limits.withdrawDailyKobo)} a day and send gifts of up to {naira(kyc.limits.sendPerGiftKobo)}. Withdrawals can only go to accounts in this name.
      </StatusPanel>
    );
  }

  return <NinStep fullName={kyc.fullName ?? ""} now={kyc.limits} next={kyc.nextLimits} onDone={() => setLoadingKey((k) => k + 1)} />;
}

function BvnStep({ onDone, next }: { onDone: () => void; next: Limits | null }) {
  const [bvn, setBvn] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [dob, setDob] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const d = await apiFetch("/kyc/bvn", {
        method: "POST",
        body: JSON.stringify({ bvn, firstName: firstName.trim(), lastName: lastName.trim(), dateOfBirth: dob }),
      });
      if (d.verified) {
        setBvn("");
        onDone();
      } else {
        setError("We couldn't match those details to a BVN record. Check the spelling of your names and your date of birth, as they appear on your BVN.");
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="mx-auto max-w-[70rem] px-5 pb-6 pt-4 sm:px-10">
      <PageHeading title="Verify your identity">We check your BVN once, so money only goes to you.</PageHeading>
      <div className="mt-8 grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[1.3fr_1fr]">
        <form onSubmit={submit} className="space-y-6 rounded-[2rem] bg-white p-5 sm:p-9">
          <h2 className="text-2xl font-extrabold">Your BVN</h2>
          {error && <FormError>{error}</FormError>}
          <TextField label="BVN" inputMode="numeric" maxLength={11} pattern="\d{11}" required autoComplete="off" hint="11 digits. Dial *565*0# on your phone to see yours." value={bvn} onChange={(e) => setBvn(e.target.value.replace(/\D/g, ""))} />
          <div className="grid gap-6 sm:grid-cols-2">
            <TextField label="First name" required autoComplete="given-name" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
            <TextField label="Last name" required autoComplete="family-name" value={lastName} onChange={(e) => setLastName(e.target.value)} />
          </div>
          <TextField label="Date of birth" type="date" required autoComplete="bday" value={dob} onChange={(e) => setDob(e.target.value)} />
          <Button type="submit" size="lg" full loading={loading}>Verify my identity</Button>
        </form>
        <aside className="rounded-[1.75rem] bg-night p-6 text-white sm:p-7">
          <h2 className="text-xl font-extrabold">Why we ask</h2>
          <p className="mt-2 text-white/75">Gifts turn into real money, so we confirm that the person withdrawing is who they say they are. We never store your BVN. Only your verified name is kept.</p>
          {next && <p className="mt-4 font-semibold text-pay">This unlocks withdrawals of up to {naira(next.withdrawDailyKobo)} a day.</p>}
        </aside>
      </div>
    </section>
  );
}

function NinStep({ fullName, now, next, onDone }: { fullName: string; now: Limits; next: Limits | null; onDone: () => void }) {
  const [nin, setNin] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [dob, setDob] = useState("");
  const [selfie, setSelfie] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!selfie) {
      setError("Take a selfie first.");
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const d = await apiFetch("/kyc/nin", {
        method: "POST",
        body: JSON.stringify({ nin, firstName: firstName.trim(), lastName: lastName.trim(), dateOfBirth: dob, selfie }),
      });
      if (d.verified) {
        setNin("");
        setSelfie(null);
        onDone();
      } else {
        setError(NIN_FAILURES[d.reason] ?? NIN_FAILURES.DETAILS_MISMATCH);
        if (d.reason === "SELFIE_MISMATCH") setSelfie(null);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="mx-auto max-w-[70rem] px-5 pb-6 pt-4 sm:px-10">
      <PageHeading title="Raise your limits">Add your NIN and a selfie to send and withdraw more.</PageHeading>
      <div className="mt-8 grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[1.3fr_1fr]">
        <form onSubmit={submit} className="space-y-6 rounded-[2rem] bg-white p-5 sm:p-9">
          <p className="flex items-center gap-2 rounded-2xl bg-mint px-4 py-3 font-bold"><Check size={20} aria-hidden="true" />BVN verified as {fullName}</p>
          <h2 className="text-2xl font-extrabold">Your NIN and a selfie</h2>
          {error && <FormError>{error}</FormError>}
          <TextField label="NIN" inputMode="numeric" maxLength={11} pattern="\d{11}" required autoComplete="off" hint="11 digits, from your NIN slip or the NIMC app. It must belong to you." value={nin} onChange={(e) => setNin(e.target.value.replace(/\D/g, ""))} />
          <div className="grid gap-6 sm:grid-cols-2">
            <TextField label="First name" required autoComplete="given-name" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
            <TextField label="Last name" required autoComplete="family-name" value={lastName} onChange={(e) => setLastName(e.target.value)} />
          </div>
          <TextField label="Date of birth" type="date" required autoComplete="bday" value={dob} onChange={(e) => setDob(e.target.value)} />
          <SelfieCapture value={selfie} onChange={setSelfie} />
          <Button type="submit" size="lg" full loading={loading}>Verify with NIN</Button>
        </form>
        <aside className="space-y-5">
          {next && (
            <div className="rounded-[1.75rem] bg-night p-6 text-white sm:p-7">
              <h2 className="text-xl font-extrabold">What this unlocks</h2>
              <dl className="mt-4 space-y-3">
                <Row label="Withdraw each day" from={naira(now.withdrawDailyKobo)} to={naira(next.withdrawDailyKobo)} />
                <Row label="Send in one gift" from={naira(now.sendPerGiftKobo)} to={naira(next.sendPerGiftKobo)} />
                <Row label="Send in 30 days" from={naira(now.sendWindowKobo)} to={naira(next.sendWindowKobo)} />
              </dl>
            </div>
          )}
          <div className="rounded-[1.75rem] bg-white p-6 sm:p-7">
            <h2 className="text-xl font-extrabold">Why we ask</h2>
            <p className="mt-2 text-bottle-soft">The selfie is compared with the photo on your NIN record, so we know the person is really you. We never store your NIN or your selfie. A NIN can belong to only one 2kay account.</p>
            <ButtonLink to="/withdraw" variant="ghost" className="mt-4">Not now, go to withdraw</ButtonLink>
          </div>
        </aside>
      </div>
    </section>
  );
}

function Row({ label, from, to }: { label: string; from: string; to: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-white/75">{label}</dt>
      <dd className="text-right font-bold"><span className="text-white/50 line-through">{from}</span> <span className="text-pay">{to}</span></dd>
    </div>
  );
}