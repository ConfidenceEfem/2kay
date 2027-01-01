import { createApp } from "./app.js";
import { createClaimProviders } from "./claims/providers.js";
import { getEnv } from "./config/env.js";
import { getDb } from "./db/client.js";
import { createBrevoMailer } from "./email/mailer.js";
import { PRODUCTION_LIMITS } from "./http/rateLimit.js";
import { createKoraClient } from "./kora/koraClient.js";
import { createFlutterwaveClient } from "./payments/flutterwaveClient.js";
import { flutterwaveCollections } from "./payments/flutterwaveCollections.js";
import { flutterwavePayouts } from "./payments/flutterwavePayouts.js";
import { koraCollections } from "./payments/koraCollections.js";
import { koraPayouts } from "./payments/payouts.js";

// Builds the whole backend from environment variables. Shared by the Render server and the Vercel function.
export function bootstrap() {
  const env = getEnv();

  if (!env.KORA_PUBLIC_KEY) {
    throw new Error("KORA_PUBLIC_KEY is not set. Add your Kora public key to the environment variables.");
  }

  const db = getDb();
  const kora = createKoraClient({
    secretKey: env.KORA_SECRET_KEY,
    publicKey: env.KORA_PUBLIC_KEY,
    baseUrl: env.KORA_BASE_URL,
  });

  // Who takes the sender's money. Withdrawals and identity checks still go through Kora for now.
  const flutterwave =
    env.PAYMENTS_PROVIDER === "flutterwave"
      ? createFlutterwaveClient({ secretKey: env.FLUTTERWAVE_SECRET_KEY!, baseUrl: env.FLUTTERWAVE_BASE_URL })
      : undefined;
  const collections = flutterwave ? flutterwaveCollections(flutterwave) : koraCollections(kora);
  const payouts = flutterwave ? flutterwavePayouts(flutterwave) : koraPayouts(kora);
  console.log(`Payments are taken by: ${collections.name}. Payouts are sent by: ${payouts.name}`);

  const claimProviders = createClaimProviders(env);
  console.log(`Social login switched on for: ${Object.keys(claimProviders).join(", ") || "none"}`);

  const mailer =
    env.BREVO_API_KEY && env.EMAIL_FROM
      ? createBrevoMailer({ apiKey: env.BREVO_API_KEY, fromEmail: env.EMAIL_FROM, fromName: env.EMAIL_FROM_NAME })
      : undefined;
  console.log(`Email is ${mailer ? "switched on" : "off (BREVO_API_KEY not set)"}`);

  const app = createApp({
    frontendUrl: env.FRONTEND_URL,
    backendUrl: env.BACKEND_URL,
    db,
    jwt: { secret: env.JWT_SECRET, expiresInSeconds: env.JWT_EXPIRES_IN_SECONDS },
    kora,
    koraSecretKey: env.KORA_SECRET_KEY,
    collections,
    payouts,
    flutterwaveSecretHash: env.PAYMENTS_PROVIDER === "flutterwave" ? env.FLUTTERWAVE_SECRET_HASH : undefined,
    identityHashSecret: env.IDENTITY_HASH_SECRET,
    telegramBotToken: env.TELEGRAM_BOT_TOKEN,
    claimProviders,
    rateLimits: PRODUCTION_LIMITS,
    requirePin: true,
    trustProxy: 1,
    mailer,
  });

  return { env, db, kora, payouts, app };
}