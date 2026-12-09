import "dotenv/config";
import { createApp } from "./app.js";
import { createClaimProviders } from "./claims/providers.js";
import { getEnv } from "./config/env.js";
import { getDb } from "./db/client.js";
import { PRODUCTION_LIMITS } from "./http/rateLimit.js";
import { createKoraClient } from "./kora/koraClient.js";
import { reconcileWithdrawals, startReconciler } from "./withdrawals/reconcile.js";
import { createBrevoMailer } from "./email/mailer.js";

const env = getEnv();

if (!env.KORA_PUBLIC_KEY) {
  console.error("KORA_PUBLIC_KEY is not set. Add your Kora public key to .env, then start the server again.");
  process.exit(1);
}

const db = getDb();
const kora = createKoraClient({
  secretKey: env.KORA_SECRET_KEY,
  publicKey: env.KORA_PUBLIC_KEY,
  baseUrl: env.KORA_BASE_URL,
});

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
  telegramBotToken: env.TELEGRAM_BOT_TOKEN,
  claimProviders,
  rateLimits: PRODUCTION_LIMITS,
    requirePin: true,
  trustProxy: 1, 
  mailer
});

app.listen(env.PORT, () => {
  console.log(`2kay API listening on port ${env.PORT}`);
});

// Every minute: settle withdrawals whose payout answer or webhook never arrived
startReconciler(() => reconcileWithdrawals(db, kora, { staleAfterMs: 60 * 60 * 1000 }), 60_000);