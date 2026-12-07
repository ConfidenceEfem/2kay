import { randomBytes } from "node:crypto";
import jwt from "jsonwebtoken";

export interface QuoteClaims {
  userId: string;
  identityId: string;
  tokens: number;
  currency: string;
  rateReference: string; // Kora's reference for the quoted rate
  rate: number;
  toAmount: number;
  quoteId: string; // unique per quote: becomes the payout reference, so a quote can be used once
  expiresAt: Date;
}

export type QuoteVerification = { ok: true; claims: QuoteClaims } | { ok: false; reason: "EXPIRED" | "INVALID" };

const TYPE = "withdrawal-quote";

export function signQuote(claims: Omit<QuoteClaims, "quoteId">, secret: string): { token: string; quoteId: string } {
  const quoteId = randomBytes(12).toString("hex");

  const token = jwt.sign(
    {
      typ: TYPE,
      uid: claims.userId,
      iid: claims.identityId,
      tok: claims.tokens,
      cur: claims.currency,
      rr: claims.rateReference,
      rate: claims.rate,
      to: claims.toAmount,
      qid: quoteId,
      exp: Math.floor(claims.expiresAt.getTime() / 1000),
    },
    secret,
    { algorithm: "HS256" }
  );

  return { token, quoteId };
}

export function verifyQuote(token: string, secret: string, now: Date = new Date()): QuoteVerification {
  try {
    const decoded = jwt.verify(token, secret, {
      algorithms: ["HS256"],
      clockTimestamp: Math.floor(now.getTime() / 1000),
    });

    if (typeof decoded === "string" || decoded.typ !== TYPE) return { ok: false, reason: "INVALID" };

    const { uid, iid, tok, cur, rr, rate, to, qid, exp } = decoded as Record<string, unknown>;
    if (
      typeof uid !== "string" ||
      typeof iid !== "string" ||
      typeof tok !== "number" ||
      typeof cur !== "string" ||
      typeof rr !== "string" ||
      typeof rate !== "number" ||
      typeof to !== "number" ||
      typeof qid !== "string" ||
      typeof exp !== "number"
    ) {
      return { ok: false, reason: "INVALID" };
    }

    return {
      ok: true,
      claims: {
        userId: uid,
        identityId: iid,
        tokens: tok,
        currency: cur,
        rateReference: rr,
        rate,
        toAmount: to,
        quoteId: qid,
        expiresAt: new Date(exp * 1000),
      },
    };
  } catch (error) {
    return { ok: false, reason: (error as { name?: string })?.name === "TokenExpiredError" ? "EXPIRED" : "INVALID" };
  }
}