import { z } from "zod";

const withoutTrailingSlash = (value: string) => value.replace(/\/+$/, "");

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  FRONTEND_URL: z.url().default("http://localhost:5173").transform(withoutTrailingSlash),
  BACKEND_URL: z.url().default("http://localhost:4000").transform(withoutTrailingSlash),
  DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, "must be a postgres connection string"),
  JWT_SECRET: z.string().min(32, "must be at least 32 characters"),
  JWT_EXPIRES_IN_SECONDS: z.coerce.number().int().positive().default(60 * 60 * 24 * 7),
  KORA_SECRET_KEY: z.string().min(1),
  KORA_BASE_URL: z.url().default("https://api.korapay.com").transform(withoutTrailingSlash),
  TELEGRAM_BOT_TOKEN: z.string().min(1).optional(),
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