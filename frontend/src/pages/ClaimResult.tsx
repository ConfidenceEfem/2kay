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
    <section className="mx-auto max-w-lg px-5 pb-10 pt-8 text-center sm:px-6 sm:pt-14">
      <div className="mx-auto grid size-20 place-items-center rounded-full bg-pay">
        <CheckCircle2 size={40} className="text-bottle" aria-hidden="true" />
      </div>
      <h1 className="mt-6 text-[2.2rem] font-extrabold leading-[1.05] tracking-tight sm:text-5xl">{username ? `@${username} is yours` : "Handle claimed"}</h1>
      <p className="mt-4 text-lg text-bottle-soft">Gifts sent to this handle now show in your balance.</p>
      <ButtonLink to="/dashboard" size="lg" full className="mt-8">See my gifts</ButtonLink>
    </section>
  );
}

export function ClaimError() {
  const [params] = useSearchParams();
  const reason = params.get("reason") ?? "";
  return (
    <section className="mx-auto max-w-lg px-5 pb-10 pt-8 text-center sm:px-6 sm:pt-14">
      <div className="mx-auto grid size-20 place-items-center rounded-full bg-coral">
        <XCircle size={40} className="text-white" aria-hidden="true" />
      </div>
      <h1 className="mt-6 text-[2.2rem] font-extrabold leading-[1.05] tracking-tight sm:text-5xl">We couldn't claim that handle</h1>
      <p className="mt-4 text-lg text-bottle-soft">{REASONS[reason] ?? "Something went wrong while claiming. Try again."}</p>
      <ButtonLink to="/claim" size="lg" full className="mt-8">Try again</ButtonLink>
    </section>
  );
}