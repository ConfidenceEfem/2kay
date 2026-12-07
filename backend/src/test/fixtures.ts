import type { Db } from "../db/client.js";
import { postCredit } from "../ledger/ledgerService.js";
import { koraRouter, ok } from "./koraHttp.js";
import type { Reply } from "./koraHttp.js";

export const processing: Reply = { status: 200, body: ok({ status: "processing" }) };
export const gatewayError: Reply = { status: 503, body: { status: false, message: "Bad Gateway" } };

// A person who has passed KYC and holds a claimed Telegram handle with a balance (default 10 tokens)
export async function createVerifiedUser(
  db: Db,
  options: { email?: string; username?: string; fullName?: string; balanceKobo?: number; verified?: boolean } = {}
) {
  const {
    email = "ada@example.com",
    username = "ada_lovelace",
    fullName = "ADA LOVELACE",
    balanceKobo = 100_000,
    verified = true,
  } = options;

  const user = await db.user.create({
    data: {
      email,
      passwordHash: "x",
      kycVerifiedAt: verified ? new Date() : null,
      kycFullName: verified ? fullName : null,
    },
  });

  const identity = await db.socialIdentity.create({
    data: { platform: "TELEGRAM", username, userId: user.id, platformUserId: `tg_${username}`, verifiedAt: new Date() },
  });

  if (balanceKobo > 0) {
    await db.$transaction((tx) =>
      postCredit(tx, {
        identityId: identity.id,
        amountKobo: balanceKobo,
        type: "GIFT_CREDIT",
        refId: "seed",
        idempotencyKey: `seed:${identity.id}`,
      })
    );
  }

  return { userId: user.id, identityId: identity.id };
}

// A fake Kora for withdrawals: the account lookup works, and the payout and its lookup answer as given
export function payoutKora(options: { disburse?: Reply; accountName?: string; verify?: Reply } = {}) {
  return koraRouter({
    "POST /misc/banks/resolve": () => ({
      status: 200,
      body: ok({ account_name: options.accountName ?? "ADA LOVELACE" }),
    }),
    "POST /transactions/disburse": () => options.disburse ?? processing,
    "GET /transactions/*": () => options.verify ?? processing,
  });
}

export const withdrawalInput = (identityId: string, overrides = {}) => ({
  identityId,
  tokens: 5,
  bankCode: "044",
  accountNumber: "0123456789",
  ...overrides,
});