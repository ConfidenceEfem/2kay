import { describe, it, expect, vi, beforeAll, beforeEach, afterAll, afterEach } from "vitest";
import request from "supertest";
import { createApp } from "../app.js";
import { signToken } from "../auth/token.js";
import type { Db } from "../db/client.js";
import { createGift, fundGift } from "../gifts/giftService.js";
import { createTestDb, hasTestDb, resetDb } from "../test/db.js";
import { createVerifiedUser, payoutKora, withdrawalInput } from "../test/fixtures.js";
import { requestWithdrawal } from "../withdrawals/withdrawalService.js";

const jwt = { secret: "s".repeat(32), expiresInSeconds: 60 };

describe.skipIf(!hasTestDb)("record exports", () => {
  let db: Db;
  let app: ReturnType<typeof createApp>;
  let auth: { Authorization: string };
  let plain: { Authorization: string };

  beforeAll(() => {
    db = createTestDb();
  });
  beforeEach(async () => {
    await resetDb(db);
    vi.spyOn(console, "error").mockImplementation(() => {});
    app = createApp({ db, jwt, kora: payoutKora().kora, koraSecretKey: "k", backendUrl: "http://localhost" });
    const staff = await db.user.create({ data: { email: "staff@2kay.test", passwordHash: "x", isStaff: true } });
    const other = await db.user.create({ data: { email: "plain@2kay.test", passwordHash: "x" } });
    auth = { Authorization: `Bearer ${signToken(staff.id, jwt)}` };
    plain = { Authorization: `Bearer ${signToken(other.id, jwt)}` };
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(async () => {
    await db.$disconnect();
  });

  it("is staff only", async () => {
    expect((await request(app).get("/admin/export/gifts.csv").set(plain)).status).toBe(403);
    expect((await request(app).get("/admin/export/withdrawals.csv")).status).toBe(401);
  });

  it("exports gifts as CSV and defuses formulas in sender emails", async () => {
    const sender = await db.user.create({ data: { email: "=cmd@example.com", passwordHash: "x" } });
    const gift = await createGift(db, { id: sender.id, email: sender.email }, { platform: "TELEGRAM", username: "ada_lovelace", tokens: 5, paymentCurrency: "NGN" });
    await fundGift(db, gift.koraReference);
    const res = await request(app).get("/admin/export/gifts.csv").set(auth);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("text/csv");
    expect(res.headers["content-disposition"]).toContain("2kay-gifts.csv");
    const lines = res.text.trim().split("\r\n");
    expect(lines[0]).toContain("sender_email");
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain(gift.id);
    expect(lines[1]).toContain("'=cmd@example.com");
    expect(lines[1]).toContain("FUNDED");
  });

  it("exports withdrawals with the account number cut to four digits", async () => {
    const { userId, identityId } = await createVerifiedUser(db);
    await requestWithdrawal(db, { kora: payoutKora().kora }, { id: userId }, withdrawalInput(identityId));
    const res = await request(app).get("/admin/export/withdrawals.csv").set(auth);
    expect(res.status).toBe(200);
    expect(res.text).toContain("6789");
    expect(res.text).not.toContain("0123456789");
    expect(res.text).not.toContain("failure");
  });

  it("checks the date range", async () => {
    expect((await request(app).get("/admin/export/gifts.csv?from=nope").set(auth)).status).toBe(400);
    expect((await request(app).get("/admin/export/gifts.csv?from=2026-12-10&to=2026-12-01").set(auth)).status).toBe(400);
    expect((await request(app).get("/admin/export/gifts.csv?from=2024-01-01&to=2026-12-01").set(auth)).status).toBe(400);
    expect((await request(app).get("/admin/export/gifts.csv?from=2026-12-01&to=2026-12-31").set(auth)).status).toBe(200);
  });
});