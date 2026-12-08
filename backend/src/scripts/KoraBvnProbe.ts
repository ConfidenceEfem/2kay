import "dotenv/config";
import { getEnv } from "../config/env.js";
import { createKoraClient, KoraApiError } from "../kora/koraClient.js";

// Shows what Kora's BVN check returns for Kora's own test BVN, so we can see exactly what a match needs.
// Prints no secrets and never prints a BVN, other than Kora's public test number.
const env = getEnv();
const mode = env.KORA_SECRET_KEY.includes("_test_") ? "TEST (sandbox)" : "LIVE";
console.log(`Kora key mode: ${mode}`);

const kora = createKoraClient({
  secretKey: env.KORA_SECRET_KEY,
  publicKey: env.KORA_PUBLIC_KEY,
  baseUrl: env.KORA_BASE_URL,
});

const TEST_BVN = "22222222222";

try {
  const data = await kora.post<Record<string, unknown>>("/identities/ng/bvn", {
    id: TEST_BVN,
    verification_consent: true,
  });
  const { image: _image, ...rest } = data as Record<string, unknown>;
  console.log("Lookup with the test BVN returned:");
  console.log(JSON.stringify(rest, null, 2));
} catch (err) {
  if (err instanceof KoraApiError) console.log(`Lookup failed: HTTP ${err.status} - ${err.message}`);
  else console.log("Lookup failed:", err);
}