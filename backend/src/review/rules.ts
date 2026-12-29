// The rules that decide what a person at 2kay should look at. They only flag: nothing here blocks money.
// Every number is a starting value to tune once there is real traffic.
export const REVIEW_THRESHOLDS = {
  largeGiftKobo: 4_000_000, // N40,000 in one gift (a single gift tops out at N50,000)
  rapidRepeatGifts: 5, // from the same sender to the same handle within 24 hours
  largeWithdrawalKobo: 20_000_000, // N200,000 in one withdrawal
};

export type FlagKind = "LARGE_GIFT" | "RAPID_REPEAT" | "SELF_GIFT" | "LARGE_WITHDRAWAL";
export interface FlagDraft { kind: FlagKind; detail: string }

const naira = (kobo: number) => `₦${(kobo / 100).toLocaleString("en-NG")}`;

export interface GiftFacts {
  amountKobo: number;
  sameSenderGiftsIn24h: number; // paid gifts from this sender to this handle in the last 24 hours, this one included
  selfGift: boolean; // the sender looks like the owner of the handle
}

export function giftFlagsFor(facts: GiftFacts): FlagDraft[] {
  const flags: FlagDraft[] = [];
  if (facts.amountKobo >= REVIEW_THRESHOLDS.largeGiftKobo) {
    flags.push({ kind: "LARGE_GIFT", detail: `A single gift of ${naira(facts.amountKobo)}.` });
  }
  if (facts.sameSenderGiftsIn24h >= REVIEW_THRESHOLDS.rapidRepeatGifts) {
    flags.push({ kind: "RAPID_REPEAT", detail: `${facts.sameSenderGiftsIn24h} gifts from the same sender to the same handle in 24 hours.` });
  }
  if (facts.selfGift) {
    flags.push({ kind: "SELF_GIFT", detail: "The sender appears to own the handle that received the gift." });
  }
  return flags;
}

export function withdrawalFlagsFor(amountKobo: number): FlagDraft[] {
  return amountKobo >= REVIEW_THRESHOLDS.largeWithdrawalKobo
    ? [{ kind: "LARGE_WITHDRAWAL", detail: `A single withdrawal of ${naira(amountKobo)}.` }]
    : [];
}