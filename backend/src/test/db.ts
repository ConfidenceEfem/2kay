import { createPrismaClient } from "../db/client.js";
import type { Db } from "../db/client.js";

export const hasTestDb = Boolean(process.env.TEST_DATABASE_URL);

export function createTestDb(): Db {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL is not set");
  return createPrismaClient(url);
}

// Empties every table so each test starts clean
export async function resetDb(db: Db): Promise<void> {
  await db.$executeRawUnsafe(
    'TRUNCATE TABLE "ReviewFlag","LedgerEntry","Withdrawal","Gift","WebhookEvent","SocialIdentity","User" RESTART IDENTITY CASCADE'
  );
}

export async function createIdentity(db: Db, username = "ada") {
  return db.socialIdentity.create({
    data: { platform: "TELEGRAM", username },
  });
}