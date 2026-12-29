import { useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router-dom";
import { apiFetch, ApiError } from "../lib/api";
import { useAuth } from "../auth/useAuth";
import Button, { ButtonLink } from "../components/Button";
import { FormError, TextField } from "../components/Field";
import { PLATFORMS } from "../components/PlatformIcon";
import PlatformPicker from "../components/PlatformPicker";
import type { Platform } from "../components/PlatformIcon";

export default function Claim() {
  const { token } = useAuth();
  const [platform, setPlatform] = useState<Platform>("TIKTOK");
  const [username, setUsername] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const data = await apiFetch("/identities/claim/start", {
        method: "POST",
        body: JSON.stringify({ platform, username: username.replace(/^@/, "").trim() }),
      });
      window.location.assign(data.authorizationUrl);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
      setLoading(false);
    }
  }

  const label = PLATFORMS.find((p) => p.value === platform)?.label;

  return (
    <section className="mx-auto grid max-w-[85rem] grid-cols-[minmax(0,1fr)] gap-8 px-5 pb-6 pt-4 sm:px-10 lg:grid-cols-[1.1fr_0.9fr] lg:items-start lg:gap-10 lg:pt-8">
      <div className="min-w-0">
        <h1 className="text-[2.4rem] font-extrabold leading-[1.03] tracking-tight sm:text-5xl">Claim a handle</h1>
        <p className="mt-3 max-w-xl text-lg text-bottle-soft">Log in with the platform to prove the handle is yours. Any gifts sent to it move to your 2kay balance. Gifts nobody claims within 30 days are refunded to the sender, so claim early.</p>

        {!token ? (
          <div className="mt-8 rounded-[2rem] bg-mint p-6 sm:p-8">
            <p className="text-xl font-extrabold">Log in to 2kay first</p>
            <p className="mt-2 text-bottle-soft">Your claimed handles are saved to your account, so you need one before you claim.</p>
            <div className="mt-6 flex flex-wrap gap-3">
              <ButtonLink to="/login" state={{ from: "/claim" }}>Log in</ButtonLink>
              <ButtonLink to="/signup" variant="outline">Create account</ButtonLink>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-8 space-y-6 rounded-[2rem] bg-white p-5 sm:p-8">
            {error && <FormError>{error}</FormError>}
            <PlatformPicker legend="Which platform?" value={platform} onChange={setPlatform} variant="cards" />
            <TextField label="Your handle" placeholder="@username" required autoCapitalize="none" autoCorrect="off" hint="Use the handle people send gifts to. You log in to this account next." value={username} onChange={(e) => setUsername(e.target.value)} />
            <Button type="submit" size="lg" full loading={loading}>Continue to {label}</Button>
            <p className="text-center text-sm text-bottle-soft">
              Already claimed a handle? <Link to="/dashboard" className="font-bold text-bottle underline decoration-pay decoration-[3px] underline-offset-[6px]">Go to your dashboard</Link>
            </p>
          </form>
        )}
      </div>

      <aside className="min-w-0 rounded-[2rem] bg-night p-6 text-white sm:p-8 lg:sticky lg:top-6">
        <h2 className="text-2xl font-extrabold">What happens next</h2>
        <ol className="mt-6 space-y-5">
          {[
            ["You log in with the platform", "This proves the handle is yours. We never post for you."],
            ["Waiting gifts move to your balance", "Anything sent to the handle shows up on your dashboard."],
            ["You verify before you cash out", "Add your BVN and set a PIN when you are ready to withdraw."],
          ].map(([t, p], i) => (
            <li key={t} className="flex gap-4">
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-pay font-extrabold text-bottle">{i + 1}</span>
              <span><strong className="block">{t}</strong><span className="text-white/75">{p}</span></span>
            </li>
          ))}
        </ol>
      </aside>
    </section>
  );
}