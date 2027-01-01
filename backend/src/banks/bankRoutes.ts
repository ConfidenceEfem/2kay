import { Router } from "express";
import { requireAuth } from "../auth/authMiddleware.js";
import type { TokenOptions } from "../auth/token.js";
import { sendError } from "../http/errors.js";
import { PaymentProviderError } from "../payments/errors.js";
import { asPayouts } from "../payments/payouts.js";
import type { PayoutsSource } from "../payments/payouts.js";

export interface BankRouterDeps {
  jwt: TokenOptions;
  kora: PayoutsSource;
  cacheMs?: number;
  now?: () => number; // injectable so tests can move the clock
}

interface CachedBanks {
  banks: { name: string; code: string }[];
  expiresAt: number;
}

export function createBankRouter({ jwt, kora, cacheMs = 60 * 60 * 1000, now = Date.now }: BankRouterDeps): Router {
  const router = Router();
  let cache: CachedBanks | undefined;

  router.use(requireAuth(jwt.secret));

  // The list of Nigerian banks for the withdrawal form. It rarely changes, so Kora is asked once an hour.
  router.get("/", async (_req, res, next) => {
    try {
      if (!cache || now() >= cache.expiresAt) {
        const banks = await asPayouts(kora).listBanks("NG");
        cache = {
          banks: banks.map(({ name, code }) => ({ name, code })).sort((a, b) => a.name.localeCompare(b.name)),
          expiresAt: now() + cacheMs,
        };
      }

      res.json({ banks: cache.banks });
    } catch (error) {
      if (error instanceof PaymentProviderError) {
        console.error(`[banks] could not load the bank list (Kora status ${error.status})`);
        sendError(res, 502, "BANKS_UNAVAILABLE", "We couldn't load the list of banks. Please try again.");
        return;
      }
      next(error);
    }
  });

  return router;
}