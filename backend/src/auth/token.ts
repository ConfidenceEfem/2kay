import jwt from "jsonwebtoken";

export interface TokenOptions {
  secret: string;
  expiresInSeconds: number;
}

export function signToken(userId: string, options: TokenOptions): string {
  return jwt.sign({}, options.secret, {
    subject: userId,
    expiresIn: options.expiresInSeconds,
    algorithm: "HS256",
  });
}

// Returns the user id, or null for anything wrong: expired, tampered, wrong secret, garbage.
// Only HS256 is accepted, which blocks the "alg: none" forgery trick.
export function verifyToken(token: string, secret: string): { userId: string } | null {
  try {
    const decoded = jwt.verify(token, secret, { algorithms: ["HS256"] });
    if (typeof decoded === "string" || typeof decoded.sub !== "string") return null;
    return { userId: decoded.sub };
  } catch {
    return null;
  }
}