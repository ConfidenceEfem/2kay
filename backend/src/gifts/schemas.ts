import { z } from "zod";
import { MAX_TOKENS_PER_GIFT } from "./money.js";

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((value) => (value ? value : undefined));

// A guest has no account, so Kora's checkout and receipt need an email from them
export const guestEmailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());

const HANDLE_RULES = {
  TELEGRAM: {
    label: "Telegram",
    min: 5,
    max: 32,
    allowed: /^[a-z0-9_]+$/,
    charactersMessage: "Handles use only letters, numbers and underscores",
  },
  X: {
    label: "X",
    min: 1,
    max: 15,
    allowed: /^[a-z0-9_]+$/,
    charactersMessage: "Handles use only letters, numbers and underscores",
  },
  TIKTOK: {
    label: "TikTok",
    min: 2,
    max: 24,
    allowed: /^[a-z0-9_.]+$/,
    charactersMessage: "TikTok handles use only letters, numbers, underscores and periods",
  },
} as const;

export const createGiftSchema = z
  .object({
    platform: z.enum(["TELEGRAM", "X", "TIKTOK"]),
    // "@Ada_Lovelace" and "ada_lovelace" mean the same person
    username: z
      .string()
      .trim()
      .transform((value) => value.replace(/^@/, "").toLowerCase()),
    tokens: z.number().int().min(1).max(MAX_TOKENS_PER_GIFT),
    message: optionalText(280),
    anonymous: z.boolean().default(false),
    senderName: optionalText(50),
    paymentCurrency: z
      .string()
      .trim()
      .toUpperCase()
      .pipe(z.string().regex(/^[A-Z]{3}$/, "Use a 3-letter currency code like USD")),
    campaignSlug: optionalText(100), // set when the gift is for a fundraiser
  })
  .superRefine((value, ctx) => {
    const { platform, username } = value;
    const rules = HANDLE_RULES[platform];

    if (!rules.allowed.test(username)) {
      ctx.addIssue({ code: "custom", path: ["username"], message: rules.charactersMessage });
    } else if (username.length < rules.min || username.length > rules.max) {
      ctx.addIssue({
        code: "custom",
        path: ["username"],
        message: `A ${rules.label} handle is ${rules.min}-${rules.max} characters`,
      });
    } else if (platform === "TIKTOK" && username.endsWith(".")) {
      ctx.addIssue({ code: "custom", path: ["username"], message: "A TikTok handle cannot end with a period" });
    }
  });

export type CreateGiftInput = z.infer<typeof createGiftSchema>;