import { z } from "zod";
import { hashPassword, verifyPassword } from "../auth/password.js";
import type { Db } from "../db/client.js";

export type PinErrorCode = "INVALID_INPUT" | "INVALID_PASSWORD" | "PIN_REQUIRED" | "PIN_INVALID" | "PIN_LOCKED";

export class PinError extends Error {
  constructor(
    public readonly code: PinErrorCode,
    public readonly issues: string[] = []
  ) {
    super(code);
    this.name = "PinError";
  }
}

export const MAX_PIN_FAILURES = 5;
export const PIN_LOCK_MS = 15 * 60 * 1000;

const pinSchema = z.string().regex(/^\d{4}$/, "A PIN is exactly 4 digits");
const setPinSchema = z.object({ password: z.string().min(1, "Enter your password"), pin: pinSchema });

export async function hasPin(db: Db, userId: string): Promise<boolean> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { pinHash: true } });
  return Boolean(user?.pinHash);
}

// Setting or changing the PIN needs the account password, so a stolen login alone can't set one
export async function setPin(db: Db, userId: string, input: unknown, options: { bcryptCost?: number } = {}) {
  const parsed = setPinSchema.safeParse(input);
  if (!parsed.success) throw new PinError("INVALID_INPUT", parsed.error.issues.map((issue) => issue.message));

  const user = await db.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
  if (!user || !(await verifyPassword(parsed.data.password, user.passwordHash))) throw new PinError("INVALID_PASSWORD");

  await db.user.update({
    where: { id: userId },
    data: { pinHash: await hashPassword(parsed.data.pin, options.bcryptCost), pinFailures: 0, pinLockedUntil: null },
  });
}

// Throws unless the PIN is right. After 5 wrong tries in a row the PIN is locked for 15 minutes.
export async function verifyPin(db: Db, userId: string, pin: unknown, now: Date = new Date()): Promise<void> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { pinHash: true, pinFailures: true, pinLockedUntil: true },
  });
  if (!user?.pinHash) throw new PinError("PIN_REQUIRED");
  if (user.pinLockedUntil && user.pinLockedUntil > now) throw new PinError("PIN_LOCKED");

  const parsed = pinSchema.safeParse(pin);
  if (parsed.success && (await verifyPassword(parsed.data, user.pinHash))) {
    if (user.pinFailures > 0 || user.pinLockedUntil) {
      await db.user.update({ where: { id: userId }, data: { pinFailures: 0, pinLockedUntil: null } });
    }
    return;
  }

  // Counted in the database in one step, so many parallel guesses can't dodge the limit
  const { pinFailures } = await db.user.update({
    where: { id: userId },
    data: { pinFailures: { increment: 1 } },
    select: { pinFailures: true },
  });

  if (pinFailures >= MAX_PIN_FAILURES) {
    await db.user.update({
      where: { id: userId },
      data: { pinFailures: 0, pinLockedUntil: new Date(now.getTime() + PIN_LOCK_MS) },
    });
    throw new PinError("PIN_LOCKED");
  }

  throw new PinError("PIN_INVALID");
}