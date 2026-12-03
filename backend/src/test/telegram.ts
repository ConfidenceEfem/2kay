import { createHash, createHmac } from "node:crypto";

export type TelegramFields = Record<string, string | number>;

export function signTelegramPayload(fields: TelegramFields, botToken: string): TelegramFields {
  const checkString = Object.keys(fields)
    .sort()
    .map((key) => `${key}=${fields[key]}`)
    .join("\n");

  const secret = createHash("sha256").update(botToken).digest();
  const hash = createHmac("sha256", secret).update(checkString).digest("hex");

  return { ...fields, hash };
}

export function telegramFields(overrides: TelegramFields = {}): TelegramFields {
  return {
    id: 777001,
    first_name: "Ada",
    username: "Ada_Lovelace",
    auth_date: Math.floor(Date.now() / 1000),
    ...overrides,
  };
}