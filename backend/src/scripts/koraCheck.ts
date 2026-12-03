import "dotenv/config";
import { getEnv } from "../config/env.js";
import { createKoraClient, KoraApiError } from "../kora/koraClient.js";

const env = getEnv();
const kora = createKoraClient({ secretKey: env.KORA_SECRET_KEY, baseUrl: env.KORA_BASE_URL });

async function check(name: string, run: () => Promise<string>) {
  try {
    console.log(`PASS ${name}: ${await run()}`);
  } catch (err) {
    if (err instanceof KoraApiError) {
      console.log(`FAIL ${name}: HTTP ${err.status} - ${err.message}`);
    } else {
      console.log(`FAIL ${name}:`, err);
    }
  }
}

await check("balances", async () => {
  const balances = await kora.getBalances();
  const summary = Object.entries(balances)
    .map(([currency, b]) => `${currency} ${b.available_balance}`)
    .join(", ");
  return summary || "no currencies returned";
});

await check("bank list (NG)", async () => {
  const banks = await kora.listBanks("NG");
  return `${banks.length} banks, first: ${banks[0]?.name}`;
});