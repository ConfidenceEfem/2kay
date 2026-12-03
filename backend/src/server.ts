import "dotenv/config";
import { createApp } from "./app.js";
import { getEnv } from "./config/env.js";
import { getDb } from "./db/client.js";
import { createKoraClient } from "./kora/koraClient.js";

const env = getEnv();

const app = createApp({
  frontendUrl: env.FRONTEND_URL,
  backendUrl: env.BACKEND_URL,
  db: getDb(),
  jwt: { secret: env.JWT_SECRET, expiresInSeconds: env.JWT_EXPIRES_IN_SECONDS },
  kora: createKoraClient({ secretKey: env.KORA_SECRET_KEY, baseUrl: env.KORA_BASE_URL }),
  koraSecretKey: env.KORA_SECRET_KEY,
  telegramBotToken: env.TELEGRAM_BOT_TOKEN,
});

app.listen(env.PORT, () => {
  console.log(`2kay API listening on port ${env.PORT}`);
});