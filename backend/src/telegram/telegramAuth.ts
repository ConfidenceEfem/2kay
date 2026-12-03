import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export interface TelegramUser {
  id: string; // Telegram's permanent numeric id: it never changes, unlike the username
  username: string; // lowercase, without the @
}

export type TelegramVerification =
  | { ok: true; user: TelegramUser }
  | { ok: false; reason: "MALFORMED" | "BAD_SIGNATURE" | "EXPIRED" | "NO_USERNAME" };

export interface TelegramVerifyOptions {
  now?: number; // unix seconds, injectable for tests
  maxAgeSeconds?: number;
}

// Follows Telegram's documented check: sort the fields, join as key=value lines, and compare
// an HMAC-SHA256 keyed with SHA256(bot token)
export function verifyTelegramLogin(
  data: unknown,
  botToken: string,
  options: TelegramVerifyOptions = {}
): TelegramVerification {
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    return { ok: false, reason: "MALFORMED" };
  }

  const { hash, ...fields } = data as Record<string, unknown>;
  if (typeof hash !== "string") return { ok: false, reason: "BAD_SIGNATURE" };

  const checkString = Object.keys(fields)
    .filter((key) => fields[key] !== undefined && fields[key] !== null)
    .sort()
    .map((key) => `${key}=${String(fields[key])}`)
    .join("\n");

  const secret = createHash("sha256").update(botToken).digest();
  const expected = createHmac("sha256", secret).update(checkString).digest();
  const given = Buffer.from(hash, "hex");

  if (given.length !== expected.length || !timingSafeEqual(expected, given)) {
    return { ok: false, reason: "BAD_SIGNATURE" };
  }

  // The signature is genuine, so only now do the contents matter
  const authDate = Number(fields.auth_date);
  if (!Number.isFinite(authDate)) return { ok: false, reason: "MALFORMED" };

  const now = options.now ?? Math.floor(Date.now() / 1000);
  const maxAge = options.maxAgeSeconds ?? 60 * 60 * 24;
  if (now - authDate > maxAge || authDate - now > 60) return { ok: false, reason: "EXPIRED" };

  const id = String(fields.id ?? "");
  if (!/^\d+$/.test(id)) return { ok: false, reason: "MALFORMED" };

  const username = typeof fields.username === "string" ? fields.username.trim().toLowerCase() : "";
  if (!username) return { ok: false, reason: "NO_USERNAME" };

  return { ok: true, user: { id, username } };
}