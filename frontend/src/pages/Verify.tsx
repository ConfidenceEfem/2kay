import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { BadgeCheck } from "lucide-react";
import { apiFetch, ApiError } from "../lib/api";
import Button, { ButtonLink } from "../components/Button";
import { FormError, TextField } from "../components/Field";

export default function Verify() {
  const [status, setStatus] = useState<"loading" | "verified" | "unverified">("loading");
  const [fullName, setFullName] = useState("");
  const [bvn, setBvn] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [dob, setDob] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    apiFetch("/kyc")
      .then((d) => {
        setFullName(d.fullName ?? "");
        setStatus(d.verified ? "verified" : "unverified");
      })
      .catch(() => setStatus("unverified"));
  }, []);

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
        setFullName(d.fullName);
        setStatus("verified");
        setBvn("");
      } else {
        setError("We couldn't match those details to a BVN record. Check the spelling of your names and your date of birth, as they appear on your BVN.");
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
    } finally {
      setLoading(false);
    }
  }

  if (status === "loading") return <section className="mx-auto max-w-xl px-6 pt-12"><div className="h-40 animate-pulse rounded-3xl bg-mint" aria-label="Loading" /></section>;

  if (status === "verified") {
    return (
      <section className="mx-auto max-w-lg px-6 py-20 text-center">
        <div className="mx-auto grid size-20 place-items-center rounded-full bg-pay-soft"><BadgeCheck size={44} className="text-pay-deep" /></div>
        <h1 className="mt-6 font-display text-3xl font-bold tracking-tight">You're verified</h1>
        <p className="mt-3 text-bottle-soft">Verified as {fullName}. Withdrawals can only go to accounts in this name.</p>
        <ButtonLink to="/withdraw" size="lg" full className="mt-8">Withdraw money</ButtonLink>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-xl px-6 pt-12">
      <h1 className="font-display text-3xl font-bold tracking-tight">Verify your identity</h1>
      <p className="mt-3 text-bottle-soft">We check your BVN once, so money only goes to you. We never store your BVN. Only your verified name is kept.</p>
      <form onSubmit={submit} className="mt-8 space-y-5">
        {error && <FormError>{error}</FormError>}
        <TextField label="BVN" inputMode="numeric" maxLength={11} pattern="\d{11}" required autoComplete="off" hint="11 digits. Dial *565*0# on your phone to see yours." value={bvn} onChange={(e) => setBvn(e.target.value.replace(/\D/g, ""))} />
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField label="First name" required autoComplete="given-name" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
          <TextField label="Last name" required autoComplete="family-name" value={lastName} onChange={(e) => setLastName(e.target.value)} />
        </div>
        <TextField label="Date of birth" type="date" required autoComplete="bday" value={dob} onChange={(e) => setDob(e.target.value)} />
        <Button type="submit" size="lg" full loading={loading}>Verify my identity</Button>
      </form>
    </section>
  );
}