import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { ShieldCheck } from "lucide-react";
import { apiFetch, ApiError } from "../lib/api";
import Button, { ButtonLink } from "../components/Button";
import { FormError, TextField } from "../components/Field";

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

  if (hasPin === null) return <section className="mx-auto max-w-xl px-6 pt-12"><div className="h-40 animate-pulse rounded-3xl bg-mint" aria-label="Loading" /></section>;

  if (done) {
    return (
      <section className="mx-auto max-w-lg px-6 py-20 text-center">
        <div className="mx-auto grid size-20 place-items-center rounded-full bg-pay-soft"><ShieldCheck size={44} className="text-pay-deep" /></div>
        <h1 className="mt-6 font-display text-3xl font-bold tracking-tight">Your PIN is set</h1>
        <p className="mt-3 text-bottle-soft">You'll enter it every time you withdraw money.</p>
        <ButtonLink to="/withdraw" size="lg" full className="mt-8">Go to withdraw</ButtonLink>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-xl px-6 pt-12">
      <h1 className="font-display text-3xl font-bold tracking-tight">{hasPin ? "Change your PIN" : "Set a withdrawal PIN"}</h1>
      <p className="mt-3 text-bottle-soft">A 4-digit PIN protects your money. Even if someone gets into your account, they can't withdraw without it.</p>
      <form onSubmit={submit} className="mt-8 space-y-5">
        {error && <FormError>{error}</FormError>}
        <TextField label="Your account password" type="password" autoComplete="current-password" required hint="We ask for this so only you can set the PIN." value={password} onChange={(e) => setPassword(e.target.value)} />
        <TextField label="New PIN" type="password" inputMode="numeric" autoComplete="off" maxLength={4} pattern="\d{4}" required value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} />
        <TextField label="Repeat the PIN" type="password" inputMode="numeric" autoComplete="off" maxLength={4} pattern="\d{4}" required value={confirm} onChange={(e) => setConfirm(e.target.value.replace(/\D/g, ""))} />
        <Button type="submit" size="lg" full loading={loading}>{hasPin ? "Change PIN" : "Set PIN"}</Button>
      </form>
    </section>
  );
}