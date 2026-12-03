import { z } from "zod";
import { MAX_TOKENS_PER_GIFT } from "./money.js";

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((value) => (value ? value : undefined));

export const createGiftSchema = z
  .object({
    platform: z.enum(["TELEGRAM", "X"]),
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
  })
  .superRefine((value, ctx) => {
    const { platform, username } = value;
    const limits = platform === "TELEGRAM" ? { min: 5, max: 32 } : { min: 1, max: 15 };

    if (!/^[a-z0-9_]+$/.test(username)) {
      ctx.addIssue({ code: "custom", path: ["username"], message: "Handles use only letters, numbers and underscores" });
    } else if (username.length < limits.min || username.length > limits.max) {
      ctx.addIssue({
        code: "custom",
        path: ["username"],
        message: `A ${platform === "TELEGRAM" ? "Telegram" : "X"} handle is ${limits.min}-${limits.max} characters`,
      });
    }
  });

export type CreateGiftInput = z.infer<typeof createGiftSchema>;