import { useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router-dom";
import { apiFetch, ApiError } from "../lib/api";
import { useAuth } from "../auth/useAuth";
import Button, { ButtonLink } from "../components/Button";
import { FormError, TextField } from "../components/Field";

import PlatformIcon, { PLATFORMS } from "../components/PlatformIcon";
import type { Platform } from "../components/PlatformIcon";

export default function Claim() {
  const { token } = useAuth();
  const [platform, setPlatform] = useState<Platform>("TELEGRAM");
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

  return (
    <section className="mx-auto max-w-xl px-6 pt-12">
      <h1 className="font-display text-3xl font-bold tracking-tight">Claim your gifts</h1>
      <p className="mt-3 text-bottle-soft">
        Log in with the platform to prove the handle is yours. Any gifts sent to it move to your 2kay balance.
      </p>

      {!token ? (
        <div className="mt-8 rounded-[2rem] bg-mint p-8">
          <p className="font-semibold">Log in to 2kay first</p>
          <p className="mt-2 text-bottle-soft">Your claimed handles are saved to your account, so you need one before you claim.</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <ButtonLink to="/login" state={{ from: "/claim" }}>Log in</ButtonLink>
            <ButtonLink to="/signup" variant="outline">Create account</ButtonLink>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="mt-8 space-y-6">
          {error && <FormError>{error}</FormError>}
          <fieldset>
            <legend className="mb-1.5 text-sm font-semibold">Which platform?</legend>
            <div className="grid grid-cols-3 gap-2">
              {PLATFORMS.map((p) => (
                <label key={p.value} className={`flex cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 px-3 py-3 font-semibold transition has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-bottle ${platform === p.value ? "border-pay bg-pay" : "border-bottle/12 bg-white hover:border-pay"}`}>
                  <input type="radio" name="platform" value={p.value} checked={platform === p.value} onChange={() => setPlatform(p.value)} className="sr-only" />
                  <PlatformIcon platform={p.value} size={17} />
                  {p.label}
                </label>
              ))}
            </div>
          </fieldset>
          <TextField label="Your handle" placeholder="@username" required autoCapitalize="none" autoCorrect="off" hint="Use the handle people send gifts to. You'll log in to this account next." value={username} onChange={(e) => setUsername(e.target.value)} />
          <Button type="submit" size="lg" full loading={loading}>Continue to {PLATFORMS.find((p) => p.value === platform)?.label}</Button>
          <p className="text-center text-sm text-bottle-soft">
            Already claimed a handle? <Link to="/dashboard" className="font-semibold text-bottle underline decoration-pay decoration-2 underline-offset-4">See your gifts</Link>
          </p>
        </form>
      )}
    </section>
  );
}