import { createHmac } from "node:crypto";

export function hashIdentity(kind: "bvn" | "nin", number: string, secret: string): string {
  return createHmac("sha256", secret).update(`${kind}:${number}`).digest("hex");
}