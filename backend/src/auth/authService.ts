import type { Db } from "../db/client.js";
import { isUniqueViolation } from "../ledger/ledgerService.js";
import { hashPassword, verifyPassword } from "./password.js";
import { loginSchema, registerSchema } from "./schemas.js";

export type AuthErrorCode = "INVALID_INPUT" | "EMAIL_TAKEN" | "INVALID_CREDENTIALS";

export class AuthError extends Error {
  constructor(
    public readonly code: AuthErrorCode,
    public readonly issues: string[] = []
  ) {
    super(code);
    this.name = "AuthError";
  }
}

export interface AuthOptions {
  bcryptCost?: number; // tests use a low value so they run fast
}

export interface PublicUser {
  id: string;
  email: string;
}

export async function registerUser(db: Db, input: unknown, options: AuthOptions = {}): Promise<PublicUser> {
  const parsed = registerSchema.safeParse(input);
  if (!parsed.success) {
    throw new AuthError("INVALID_INPUT", parsed.error.issues.map((issue) => issue.message));
  }

  const { email, password } = parsed.data;
  const passwordHash = await hashPassword(password, options.bcryptCost);

  try {
    return await db.user.create({
      data: { email, passwordHash },
      select: { id: true, email: true },
    });
  } catch (error) {
    // The database's unique rule on email is the real guard: it also stops two
    // simultaneous sign-ups with the same email.
    if (isUniqueViolation(error)) throw new AuthError("EMAIL_TAKEN");
    throw error;
  }
}

// Used when the email doesn't exist, so the response takes as long as a real check
let dummyHash: Promise<string> | undefined;

export async function loginUser(db: Db, input: unknown, options: AuthOptions = {}): Promise<PublicUser> {
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) {
    throw new AuthError("INVALID_INPUT", parsed.error.issues.map((issue) => issue.message));
  }

  const { email, password } = parsed.data;
  const user = await db.user.findUnique({ where: { email } });

  if (!user) {
    dummyHash ??= hashPassword("dummy-password-for-timing", options.bcryptCost);
    await verifyPassword(password, await dummyHash);
    throw new AuthError("INVALID_CREDENTIALS");
  }

  const passwordMatches = await verifyPassword(password, user.passwordHash);
  if (!passwordMatches) throw new AuthError("INVALID_CREDENTIALS");

  return { id: user.id, email: user.email };
}