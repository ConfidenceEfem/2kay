import { describe, it, expect } from "vitest";
import { signTelegramPayload } from "../test/telegram.js";
import { verifyTelegramLogin } from "./telegramAuth.js";

const BOT_TOKEN = "123456:test-bot-token";
const NOW = 1_700_000_100;

const fields = { id: 777001, first_name: "Ada", username: "Ada_Lovelace", auth_date: 1_700_000_000 };
const signed = () => signTelegramPayload(fields, BOT_TOKEN);

describe("verifyTelegramLogin", () => {
  it("accepts a genuine payload and returns a normalized user", () => {
    expect(verifyTelegramLogin(signed(), BOT_TOKEN, { now: NOW })).toEqual({
      ok: true,
      user: { id: "777001", username: "ada_lovelace" },
    });
  });

  it("rejects a payload signed with a different bot token", () => {
    const forged = signTelegramPayload(fields, "999:other-token");
    expect(verifyTelegramLogin(forged, BOT_TOKEN, { now: NOW })).toEqual({ ok: false, reason: "BAD_SIGNATURE" });
  });

  it("rejects a payload whose contents were changed after signing", () => {
    const tampered = { ...signed(), id: 999999 };
    expect(verifyTelegramLogin(tampered, BOT_TOKEN, { now: NOW })).toEqual({ ok: false, reason: "BAD_SIGNATURE" });
  });

  it("rejects a missing or garbage hash", () => {
    const { hash: _hash, ...withoutHash } = signed();
    expect(verifyTelegramLogin(withoutHash, BOT_TOKEN, { now: NOW }).ok).toBe(false);
    expect(verifyTelegramLogin({ ...fields, hash: "zzzz" }, BOT_TOKEN, { now: NOW }).ok).toBe(false);
  });

  it("rejects a payload older than a day", () => {
    const result = verifyTelegramLogin(signed(), BOT_TOKEN, { now: NOW + 60 * 60 * 24 + 1_000 });
    expect(result).toEqual({ ok: false, reason: "EXPIRED" });
  });

  it("rejects a payload dated in the future", () => {
    const result = verifyTelegramLogin(signed(), BOT_TOKEN, { now: NOW - 10_000 });
    expect(result).toEqual({ ok: false, reason: "EXPIRED" });
  });

  it("rejects an account with no username", () => {
    const { username: _username, ...noUsername } = fields;
    const result = verifyTelegramLogin(signTelegramPayload(noUsername, BOT_TOKEN), BOT_TOKEN, { now: NOW });
    expect(result).toEqual({ ok: false, reason: "NO_USERNAME" });
  });

  it("rejects things that are not a payload", () => {
    expect(verifyTelegramLogin(null, BOT_TOKEN).ok).toBe(false);
    expect(verifyTelegramLogin("text", BOT_TOKEN).ok).toBe(false);
    expect(verifyTelegramLogin([], BOT_TOKEN).ok).toBe(false);
  });
});