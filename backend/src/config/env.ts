import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  FRONTEND_URL: z.string().url().default("http://localhost:5173"),
  DATABASE_URL: z
    .string()
    .regex(/^postgres(ql)?:\/\//, "DATABASE_URL must start with postgresql://"),
  KORA_SECRET_KEY: z.string().min(1, "KORA_SECRET_KEY is required"),
  KORA_BASE_URL: z
    .string()
    .url()
    .default("https://api.korapay.com")
    .transform((url) => url.replace(/\/+$/, "")), // remove any trailing slash
});

export type Env = z.infer<typeof envSchema>;

// Takes the settings as an argument so tests can pass fake ones
export function loadEnv(source: NodeJS.ProcessEnv): Env {
  const result = envSchema.safeParse(source);

  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    throw new Error(`Invalid environment variables:\n${problems}`);
  }

  return result.data;
}

let cached: Env | undefined;

// The real app uses this: it reads the settings once, then reuses them
export function getEnv(): Env {
  cached ??= loadEnv(process.env);
  return cached;
}