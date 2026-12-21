import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { BadgeCheck } from "lucide-react";
import { apiFetch, ApiError } from "../lib/api";
import Button, { ButtonLink } from "../components/Button";
import { FormError, TextField } from "../components/Field";
import PageHeading from "../components/PageHeading";
import StatusPanel from "../components/StatusPanel";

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

  if (status === "loading") return <section className="mx-auto max-w-[70rem] px-5 pt-4 sm:px-10"><div className="h-60 animate-pulse rounded-[2rem] bg-white" aria-label="Loading" /></section>;

  if (status === "verified") {
    return (
      <StatusPanel icon={<BadgeCheck size={40} />} title="You're verified" actions={<ButtonLink to="/withdraw" size="lg" full>Withdraw money</ButtonLink>}>
        Verified as {fullName}. Withdrawals can only go to accounts in this name.
      </StatusPanel>
    );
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
        </aside>
      </div>
    </section>
  );
}