import { createHash, randomBytes } from "node:crypto";

// PKCE: we keep the verifier secret and send only its hash. Only we can finish the login.
export function generatePkcePair() {
  const codeVerifier = randomBytes(32).toString("base64url");
  const codeChallenge = createHash("sha256").update(codeVerifier).digest("base64url");
  return { codeVerifier, codeChallenge };
}