import { useState } from "react";
import type { FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { apiFetch, ApiError } from "../lib/api";
import { useAuth } from "../auth/useAuth";
import Button from "../components/Button";
import { FormError, TextField } from "../components/Field";
import AuthShell from "./AuthShell";

export default function Signup() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? "/dashboard";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const body = JSON.stringify({ email, password });
      let data = await apiFetch("/auth/register", { method: "POST", body });
      let token = data?.token ?? data?.accessToken;
      if (!token) {
        data = await apiFetch("/auth/login", { method: "POST", body });
        token = data?.token ?? data?.accessToken;
      }
      if (!token) throw new ApiError("Your account was created. Log in to continue.", "NO_TOKEN", 200);
      login(token, email);
      navigate(from, { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.code === "EMAIL_TAKEN") setError("An account with this email already exists. Log in instead.");
      else setError(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthShell mode="signup" title="Create your account" subtitle="Claim gifts sent to your handle and cash them out in naira.">
      <form onSubmit={submit} className="space-y-6">
        {error && <FormError>{error}</FormError>}
        <TextField label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <TextField label="Password" type="password" autoComplete="new-password" required minLength={8} hint="At least 8 characters." value={password} onChange={(e) => setPassword(e.target.value)} />
        <Button type="submit" full size="lg" loading={loading}>Create account</Button>
      </form>
      <p className="mt-6 text-center text-bottle-soft">
        Already have an account? <Link to="/login" state={location.state} className="font-bold text-bottle underline decoration-pay decoration-[3px] underline-offset-[6px]">Log in</Link>
      </p>
    </AuthShell>
  );
}