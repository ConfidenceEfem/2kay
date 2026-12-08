import { useSearchParams } from "react-router-dom";
import { CheckCircle2, XCircle } from "lucide-react";
import { ButtonLink } from "../components/Button";

const REASONS: Record<string, string> = {
  ACCESS_DENIED: "You cancelled the login, so nothing was claimed.",
  MISSING_PARAMS: "The login didn't finish properly. Start the claim again.",
  EXPIRED: "That login took too long. Start the claim again.",
  USERNAME_MISMATCH: "The account you logged in with isn't the handle you entered. Log in with the matching account.",
  NO_USERNAME: "That account has no username we can read. Set a username on the platform and try again.",
  NO_TELEGRAM_USERNAME: "Your Telegram account has no username. Set one in Telegram settings and try again.",
  IDENTITY_TAKEN: "This handle is already claimed by another 2kay account.",
  UNSUPPORTED_PLATFORM: "That platform isn't supported for claiming yet.",
  VERIFICATION_FAILED: "We couldn't verify the login with the platform. Try again in a moment.",
};

export function ClaimSuccess() {
  const [params] = useSearchParams();
  const username = params.get("username");
  return (
    <section className="mx-auto max-w-lg px-6 py-20 text-center">
      <div className="mx-auto grid size-20 place-items-center rounded-full bg-pay-soft">
        <CheckCircle2 size={44} className="text-pay-deep" />
      </div>
      <h1 className="mt-6 font-display text-3xl font-bold tracking-tight">{username ? `@${username} is yours` : "Handle claimed"}</h1>
      <p className="mt-3 text-bottle-soft">Gifts sent to this handle now show in your balance.</p>
      <ButtonLink to="/dashboard" size="lg" full className="mt-8">See my gifts</ButtonLink>
    </section>
  );
}

export function ClaimError() {
  const [params] = useSearchParams();
  const reason = params.get("reason") ?? "";
  return (
    <section className="mx-auto max-w-lg px-6 py-20 text-center">
      <div className="mx-auto grid size-20 place-items-center rounded-full bg-coral/10">
        <XCircle size={44} className="text-coral" />
      </div>
      <h1 className="mt-6 font-display text-3xl font-bold tracking-tight">We couldn't claim that handle</h1>
      <p className="mt-3 text-bottle-soft">{REASONS[reason] ?? "Something went wrong while claiming. Try again."}</p>
      <ButtonLink to="/claim" size="lg" full className="mt-8">Try again</ButtonLink>
    </section>
  );
}