import { useState } from "react";
import type { FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { apiFetch, ApiError } from "../lib/api";
import { useAuth } from "../auth/useAuth";
import Button from "../components/Button";
import { FormError, TextField } from "../components/Field";
import AuthShell from "./AuthShell";

export default function Login() {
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
      const data = await apiFetch("/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
      const token = data?.token ?? data?.accessToken;
      if (!token) throw new ApiError("Login worked but no session came back. Try again.", "NO_TOKEN", 200);
      login(token, data?.user?.email ?? email);
      navigate(from, { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.code === "INVALID_CREDENTIALS") setError("That email and password don't match.");
      else setError(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthShell mode="login" title="Welcome back" subtitle="Log in to see your gifts and cash out.">
      <form onSubmit={submit} className="space-y-6">
        {error && <FormError>{error}</FormError>}
        <TextField label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <TextField label="Password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        <Button type="submit" full size="lg" loading={loading}>Log in</Button>
      </form>
      <p className="mt-6 text-center text-bottle-soft">
        New to 2kay? <Link to="/signup" state={location.state} className="font-bold text-bottle underline decoration-pay decoration-[3px] underline-offset-[6px]">Create an account</Link>
      </p>
    </AuthShell>
  );
}