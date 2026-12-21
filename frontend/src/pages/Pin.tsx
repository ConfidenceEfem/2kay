import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { ShieldCheck } from "lucide-react";
import { apiFetch, ApiError } from "../lib/api";
import Button, { ButtonLink } from "../components/Button";
import { FormError, TextField } from "../components/Field";
import PageHeading from "../components/PageHeading";
import PinInput from "../components/PinInput";
import StatusPanel from "../components/StatusPanel";

export default function Pin() {
  const [hasPin, setHasPin] = useState<boolean | null>(null);
  const [password, setPassword] = useState("");
  const [pin, setPin] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    apiFetch("/pin").then((d) => setHasPin(d.hasPin)).catch(() => setHasPin(false));
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (pin.length !== 4) return setError("Your PIN needs 4 digits.");
    if (pin !== confirm) return setError("The two PINs don't match.");
    setLoading(true);
    try {
      await apiFetch("/pin", { method: "POST", body: JSON.stringify({ password, pin }) });
      setDone(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
    } finally {
      setLoading(false);
    }
  }

  if (hasPin === null) return <section className="mx-auto max-w-[70rem] px-5 pt-4 sm:px-10"><div className="h-60 animate-pulse rounded-[2rem] bg-white" aria-label="Loading" /></section>;

  if (done) {
    return (
      <StatusPanel icon={<ShieldCheck size={40} />} title="Your PIN is set" actions={<ButtonLink to="/withdraw" size="lg" full>Go to withdraw</ButtonLink>}>
        You'll enter it every time you withdraw money.
      </StatusPanel>
    );
  }

  return (
    <section className="mx-auto max-w-[70rem] px-5 pb-6 pt-4 sm:px-10">
      <PageHeading title={hasPin ? "Change your PIN" : "Withdrawal PIN"}>You enter this PIN every time you withdraw.</PageHeading>
      <div className="mt-8 grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[1.3fr_1fr]">
        <form onSubmit={submit} className="space-y-7 rounded-[2rem] bg-white p-5 sm:p-9">
          {error && <FormError>{error}</FormError>}
          <TextField label="Account password" type="password" autoComplete="current-password" required hint="We ask for it so nobody with only your login can set a PIN." value={password} onChange={(e) => setPassword(e.target.value)} />
          <PinInput label="New PIN" value={pin} onChange={setPin} />
          <PinInput label="Repeat the PIN" value={confirm} onChange={setConfirm} />
          <Button type="submit" size="lg" full loading={loading}>{hasPin ? "Change PIN" : "Save PIN"}</Button>
        </form>
        <aside className="space-y-5">
          <div className="rounded-[1.75rem] bg-night p-6 text-white sm:p-7">
            <h2 className="text-xl font-extrabold">How the PIN works</h2>
            <p className="mt-2 text-white/75">It is four digits and only you know it. After five wrong tries we lock withdrawals for 15 minutes. You stay logged in.</p>
          </div>
          <div className="rounded-[1.75rem] bg-white p-6 sm:p-7">
            <h2 className="text-xl font-extrabold">Keep it safe</h2>
            <p className="mt-2 text-bottle-soft">Do not use your birth year or 1234. We will never ask you for your PIN by email, DM or phone.</p>
          </div>
        </aside>
      </div>
    </section>
  );
}