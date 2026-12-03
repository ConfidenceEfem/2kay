import { createHmac, timingSafeEqual } from "node:crypto";

// Kora signs ONLY the "data" object of the webhook, using your secret key
export function computeKoraSignature(data: unknown, secretKey: string): string {
  return createHmac("sha256", secretKey).update(JSON.stringify(data)).digest("hex");
}

export function verifyKoraSignature(data: unknown, signature: string | undefined, secretKey: string): boolean {
  if (data === undefined || typeof signature !== "string" || signature.length === 0) return false;

  const expected = Buffer.from(computeKoraSignature(data, secretKey), "hex");
  const given = Buffer.from(signature, "hex");

  // timingSafeEqual needs equal lengths, and a constant-time compare avoids leaking
  // how many characters matched
  return given.length === expected.length && timingSafeEqual(expected, given);
}