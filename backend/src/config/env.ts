import { z } from "zod";

const withoutTrailingSlash = (value: string) => value.replace(/\/+$/, "");

// Each platform needs both of its credentials, or neither
const CREDENTIAL_PAIRS = [
  ["X_CLIENT_ID", "X_CLIENT_SECRET"],
  ["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"],
  ["TELEGRAM_BOT_ID", "TELEGRAM_BOT_SECRET"],
  ["BREVO_API_KEY", "EMAIL_FROM"],
] as const;

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().positive().default(4000),
    FRONTEND_URL: z.url().default("http://localhost:5173").transform(withoutTrailingSlash),
    BACKEND_URL: z.url().default("http://localhost:4000").transform(withoutTrailingSlash),
    DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, "must be a postgres connection string"),
    JWT_SECRET: z.string().min(32, "must be at least 32 characters"),
    // Key for the one-way hashes of BVN and NIN. Never change it once users are verified: every hash would stop matching.
    IDENTITY_HASH_SECRET: z.string().min(32, "must be at least 32 characters"),
    JWT_EXPIRES_IN_SECONDS: z.coerce.number().int().positive().default(60 * 60 * 24 * 7),
    KORA_SECRET_KEY: z.string().min(1),
    KORA_PUBLIC_KEY: z.string().min(1).optional(),
    KORA_BASE_URL: z.url().default("https://api.korapay.com").transform(withoutTrailingSlash),
    // Who takes the sender's money. Kora until told otherwise.
    PAYMENTS_PROVIDER: z.enum(["kora", "flutterwave"]).default("kora"),
    FLUTTERWAVE_SECRET_KEY: z.string().min(1).optional(),
    // The "secret hash" you type into Flutterwave's webhook settings. Flutterwave sends it back with every webhook.
    FLUTTERWAVE_SECRET_HASH: z.string().min(16, "must be at least 16 characters").optional(),
    FLUTTERWAVE_BASE_URL: z.url().default("https://api.flutterwave.com").transform(withoutTrailingSlash),
    TELEGRAM_BOT_TOKEN: z.string().min(1).optional(),
    X_CLIENT_ID: z.string().min(1).optional(),
    X_CLIENT_SECRET: z.string().min(1).optional(),
    TIKTOK_CLIENT_KEY: z.string().min(1).optional(),
    TIKTOK_CLIENT_SECRET: z.string().min(1).optional(),
    TELEGRAM_BOT_ID: z.string().min(1).optional(),
    TELEGRAM_BOT_SECRET: z.string().min(1).optional(),
    BREVO_API_KEY: z.string().min(1).optional(),
    EMAIL_FROM: z.email().optional(), // a sender verified in Brevo
    EMAIL_FROM_NAME: z.string().min(1).default("2kay"),
  })
  .superRefine((value, ctx) => {
    if (value.PAYMENTS_PROVIDER === "flutterwave") {
      for (const name of ["FLUTTERWAVE_SECRET_KEY", "FLUTTERWAVE_SECRET_HASH"] as const) {
        if (!value[name]) ctx.addIssue({ code: "custom", path: [name], message: `is required when PAYMENTS_PROVIDER is flutterwave` });
      }
    }
    for (const [first, second] of CREDENTIAL_PAIRS) {
      if (Boolean(value[first]) !== Boolean(value[second])) {
        ctx.addIssue({
          code: "custom",
          path: [value[first] ? second : first],
          message: `${first} and ${second} must be set together`,
        });
      }
    }
  });

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);

  if (!result.success) {
    // Only names and messages are listed, never the values, so secrets can't leak into logs
    const problems = result.error.issues
      .map((issue) => `- ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    throw new Error(`Invalid environment variables:\n${problems}`);
  }

  return result.data;
}

let cached: Env | undefined;

export function getEnv(): Env {
  cached ??= loadEnv(process.env);
  return cached;
}