import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import request from "supertest";
import { createApp } from "../app.js";
import { signToken } from "../auth/token.js";
import type { Db } from "../db/client.js";
import { postCredit } from "../ledger/ledgerService.js";
import { createTestDb, hasTestDb, resetDb } from "../test/db.js";
import { signTelegramPayload, telegramFields } from "../test/telegram.js";

const jwt = { secret: "s".repeat(32), expiresInSeconds: 60 };
const BOT_TOKEN = "123456:test-bot-token";

describe.skipIf(!hasTestDb)("identity routes", () => {
  let db: Db;
  let token: string;
  let app: ReturnType<typeof createApp>;

  beforeAll(() => {
    db = createTestDb();
    app = createApp({ db, jwt, telegramBotToken: BOT_TOKEN });
  });

  beforeEach(async () => {
    await resetDb(db);
    const user = await db.user.create({ data: { email: "a@example.com", passwordHash: "x" } });
    token = signToken(user.id, jwt);
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  const claim = (payload: object, theApp = app, theToken = token) =>
    request(theApp).post("/identities/claim/telegram").set("Authorization", `Bearer ${theToken}`).send(payload);

  const signed = (overrides = {}) => signTelegramPayload(telegramFields(overrides), BOT_TOKEN);

  async function giftTo(username: string, amountKobo: number) {
    const identity = await db.socialIdentity.create({ data: { platform: "TELEGRAM", username } });
    await db.$transaction((tx) =>
      postCredit(tx, {
        identityId: identity.id,
        amountKobo,
        type: "GIFT_CREDIT",
        refId: "g",
        idempotencyKey: `gift:${username}`,
      })
    );
  }

  it("requires login for both routes", async () => {
    expect((await request(app).get("/identities")).status).toBe(401);
    expect((await request(app).post("/identities/claim/telegram").send(signed())).status).toBe(401);
  });

  it("starts with no identities", async () => {
    const response = await request(app).get("/identities").set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ identities: [], totalKobo: 0 });
  });

  it("claims a gifted handle and then lists it with its balance", async () => {
    await giftTo("ada_lovelace", 50_000);

    const response = await claim(signed());

    expect(response.status).toBe(200);
    expect(response.body.identity).toMatchObject({ username: "ada_lovelace", balanceKobo: 50_000 });

    const listed = await request(app).get("/identities").set("Authorization", `Bearer ${token}`);
    expect(listed.body.totalKobo).toBe(50_000);
    expect(listed.body.identities).toHaveLength(1);
  });

  it("rejects a payload signed with the wrong bot token", async () => {
    const forged = signTelegramPayload(telegramFields(), "999:other-token");

    const response = await claim(forged);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_TELEGRAM_LOGIN");
    expect(await db.socialIdentity.count()).toBe(0);
  });

  it("rejects a payload that was changed after signing", async () => {
    await giftTo("someone_else", 99_000);
    const tampered = { ...signed(), username: "someone_else" };

    const response = await claim(tampered);

    expect(response.status).toBe(400);
    expect((await db.socialIdentity.findFirstOrThrow({ where: { username: "someone_else" } })).userId).toBeNull();
  });

  it("rejects an old payload", async () => {
    const stale = signed({ auth_date: Math.floor(Date.now() / 1000) - 60 * 60 * 25 });

    expect((await claim(stale)).status).toBe(400);
  });

  it("gives the same message for every verification failure", async () => {
    const forged = await claim(signTelegramPayload(telegramFields(), "999:other-token"));
    const stale = await claim(signed({ auth_date: 1_000 }));

    expect(stale.body).toEqual(forged.body);
  });

  it("returns 409 when another account already claimed the handle", async () => {
    await claim(signed());
    const other = await db.user.create({ data: { email: "b@example.com", passwordHash: "x" } });

    const response = await claim(signed(), app, signToken(other.id, jwt));

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("IDENTITY_TAKEN");
  });

  it("answers 503 when no Telegram bot token is configured", async () => {
    const unconfigured = createApp({ db, jwt });

    const response = await claim(signed(), unconfigured);

    expect(response.status).toBe(503);
  });
});