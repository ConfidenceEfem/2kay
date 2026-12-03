import { z } from "zod";

// bcrypt only reads the first 72 bytes of a password, so longer ones are refused
const MAX_PASSWORD_BYTES = 72;

const email = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address").max(254));

export const registerSchema = z.object({
  email,
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .refine((value) => Buffer.byteLength(value, "utf8") <= MAX_PASSWORD_BYTES, "Password is too long"),
});

// Login only checks the shape: the real check is comparing against the stored hash
export const loginSchema = z.object({
  email,
  password: z.string().min(1, "Enter your password").max(200),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;