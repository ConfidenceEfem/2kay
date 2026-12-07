import { describe, it, expect, vi, beforeAll, beforeEach, afterAll, afterEach } from "vitest";
import request from "supertest";
import { createApp } from "../app.js";
import { signToken } from "../auth/token.js";
import type { Db } from "../db/client.js";
import { KoraApiError } from "../kora/koraClient.js";
import type { KoraClient } from "../kora/koraClient.js";
import { createTestDb, hasTestDb, resetDb } from "../test/db.js";
import { createGift } from "./giftService.js";

const jwt = { secret: "s".repeat(32), expiresInSeconds: 60 };
const FRONTEND = "http://localhost:5173";
const BACKEND = "https://api.example.com";

const body = { platform: "TELEGRAM", username: "ada_lovelace", tokens: 5, paymentCurrency: "USD" };
const guestBody = { ...body, senderEmail: "Guest@Example.com" };

type Fake = KoraClient & { post: ReturnType<typeof vi.fn>; get: ReturnType<typeof vi.fn> };

function fakeKora(overrides: { post?: () => Promise<unknown>; get?: () => Promise<unknown> } = {}): Fake {
  return {
    post: vi.fn(overrides.post ?? (async () => ({ checkout_url: "https://checkout.korapay.com/abc/pay" }))),
    get: vi.fn(overrides.get ?? (async () => ({ status: "pending", amount: 500, currency: "NGN" }))),
  } as unknown as Fake;
}

describe.skipIf(!hasTestDb)("gift routes", () => {
  let db: Db;
  let token: string;
  let userId: string;

  beforeAll(() => {
    db = createTestDb();
  });

  beforeEach(async () => {
    await resetDb(db);
    const user = await db.user.create({ data: { email: "sender@example.com", passwordHash: "x" } });
    userId = user.id;
    token = signToken(user.id, jwt);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  const appWith = (kora: KoraClient) =>
    createApp({ db, jwt, kora, koraSecretKey: "k", frontendUrl: FRONTEND, backendUrl: BACKEND, bcryptCost: 4 });

  const auth = (req: request.Test) => req.set("Authorization", `Bearer ${token}`);

  describe("POST /gifts as a logged-in user", () => {
    it("returns the payment link and a gift without internal references", async () => {
      const kora = fakeKora();

      const response = await auth(request(appWith(kora)).post("/gifts")).send(body);

      expect(response.status).toBe(201);
      expect(response.body.checkoutUrl).toBe("https://checkout.korapay.com/abc/pay");
      expect(response.body.gift).toMatchObject({
        tokens: 5,
        amountKobo: 50_000,
        status: "PENDING",
        paymentCurrency: "USD",
        recipient: { platform: "TELEGRAM", username: "ada_lovelace" },
      });
      expect(JSON.stringify(response.body)).not.toContain("2kay_gift_");
    });

    it("tells Kora where to send the sender and where to send the webhook", async () => {
      const kora = fakeKora();

      await auth(request(appWith(kora)).post("/gifts")).send(body);

      const [path, sent] = kora.post.mock.calls[0]!;
      expect(path).toBe("/charges/initialize");
      expect(sent).toMatchObject({
        redirect_url: `${FRONTEND}/gift/complete`,
        notification_url: `${BACKEND}/webhooks/kora`,
        customer: { email: "sender@example.com" },
      });
    });

    it("uses the account's email, ignoring any email in the request", async () => {
      const kora = fakeKora();

      await auth(request(appWith(kora)).post("/gifts")).send({ ...body, senderEmail: "someone-else@example.com" });

      expect(kora.post.mock.calls[0]![1]).toMatchObject({ customer: { email: "sender@example.com" } });
      expect((await db.gift.findMany())[0]).toMatchObject({ senderId: userId, senderEmail: "sender@example.com" });
    });

    it("returns 400 with issues for bad input and never calls Kora", async () => {
      const kora = fakeKora();

      const response = await auth(request(appWith(kora)).post("/gifts")).send({ ...body, tokens: 0, username: "x" });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe("INVALID_INPUT");
      expect(response.body.error.issues.length).toBeGreaterThanOrEqual(2);
      expect(kora.post).not.toHaveBeenCalled();
      expect(await db.gift.count()).toBe(0);
    });

    it("returns 502 without leaking Kora's message, and marks the gift failed", async () => {
      const kora = fakeKora({
        post: async () => {
          throw new KoraApiError("internal provider detail", 400);
        },
      });

      const response = await auth(request(appWith(kora)).post("/gifts")).send(body);

      expect(response.status).toBe(502);
      expect(response.body.error.code).toBe("PAYMENT_PROVIDER_ERROR");
      expect(JSON.stringify(response.body)).not.toContain("internal provider detail");
      expect((await db.gift.findMany())[0]!.status).toBe("FAILED");
    });

    it("rejects a valid token whose user no longer exists", async () => {
      await db.user.delete({ where: { id: userId } });

      const response = await auth(request(appWith(fakeKora())).post("/gifts")).send(body);
      expect(response.status).toBe(401);
    });

    it("rejects a bad or expired token instead of treating the sender as a guest", async () => {
      const kora = fakeKora();

      const response = await request(appWith(kora))
        .post("/gifts")
        .set("Authorization", "Bearer not-a-real-token")
        .send(guestBody);

      expect(response.status).toBe(401);
      expect(kora.post).not.toHaveBeenCalled();
      expect(await db.gift.count()).toBe(0);
    });
  });

  describe("POST /gifts as a guest", () => {
    it("works without an account, using the email from the request", async () => {
      const kora = fakeKora();

      const response = await request(appWith(kora)).post("/gifts").send(guestBody);

      expect(response.status).toBe(201);
      expect(response.body.checkoutUrl).toBe("https://checkout.korapay.com/abc/pay");
      expect(kora.post.mock.calls[0]![1]).toMatchObject({ customer: { email: "guest@example.com" } });

      const [gift] = await db.gift.findMany();
      expect(gift).toMatchObject({ senderId: null, senderEmail: "guest@example.com", status: "PENDING" });
    });

    it.each([
      ["missing", {}],
      ["not an email", { senderEmail: "nope" }],
      ["empty", { senderEmail: "  " }],
      ["not text", { senderEmail: 42 }],
    ])("refuses when the email is %s, and never calls Kora", async (_label, extra) => {
      const kora = fakeKora();

      const response = await request(appWith(kora)).post("/gifts").send({ ...body, ...extra });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe("INVALID_INPUT");
      expect(kora.post).not.toHaveBeenCalled();
      expect(await db.gift.count()).toBe(0);
    });

    it("still validates the gift itself", async () => {
      const kora = fakeKora();

      const response = await request(appWith(kora)).post("/gifts").send({ ...guestBody, tokens: 0 });

      expect(response.status).toBe(400);
      expect(kora.post).not.toHaveBeenCalled();
    });
  });

  describe("GET /gifts/:reference", () => {
    const makeGift = () => createGift(db, { id: userId, email: "sender@example.com" }, body);
    const makeGuestGift = () => createGift(db, { id: null, email: "guest@example.com" }, body);

    const balance = async () =>
      (await db.socialIdentity.findUniqueOrThrow({
        where: { platform_username: { platform: "TELEGRAM", username: "ada_lovelace" } },
      })).balanceKobo;

    it("returns 404 for an unknown reference, with or without login", async () => {
      expect((await request(appWith(fakeKora())).get("/gifts/2kay_gift_nope")).status).toBe(404);
      expect((await auth(request(appWith(fakeKora())).get("/gifts/2kay_gift_nope"))).status).toBe(404);
    });

    it("lets a guest check their gift by reference, without login", async () => {
      const gift = await makeGuestGift();

      const response = await request(appWith(fakeKora())).get(`/gifts/${gift.koraReference}`);

      expect(response.status).toBe(200);
      expect(response.body.gift).toMatchObject({ status: "PENDING", tokens: 5 });
    });

    it("never shows the sender's email or the reference", async () => {
      const gift = await makeGuestGift();

      const response = await request(appWith(fakeKora())).get(`/gifts/${gift.koraReference}`);

      expect(JSON.stringify(response.body)).not.toContain("guest@example.com");
      expect(JSON.stringify(response.body)).not.toContain("2kay_gift_");
    });

    it("shows a pending gift as pending when Kora says it is not paid yet", async () => {
      const gift = await makeGift();

      const response = await auth(request(appWith(fakeKora())).get(`/gifts/${gift.koraReference}`));

      expect(response.status).toBe(200);
      expect(response.body.gift.status).toBe("PENDING");
      expect(await balance()).toBe(0);
    });

    it("funds a guest's gift when Kora confirms the payment, even if the webhook never arrived", async () => {
      const gift = await makeGuestGift();
      const kora = fakeKora({ get: async () => ({ status: "success", amount: 25, currency: "USD" }) });

      const response = await request(appWith(kora)).get(`/gifts/${gift.koraReference}`);

      expect(response.body.gift.status).toBe("FUNDED");
      expect(await balance()).toBe(50_000);
    });

    it("stays pending, without an error, when Kora cannot be reached", async () => {
      const gift = await makeGift();
      const kora = fakeKora({
        get: async () => {
          throw new KoraApiError("Could not reach Kora", 0);
        },
      });

      const response = await auth(request(appWith(kora)).get(`/gifts/${gift.koraReference}`));

      expect(response.status).toBe(200);
      expect(response.body.gift.status).toBe("PENDING");
    });

    it("does not ask Kora again for a gift that is already funded", async () => {
      const gift = await makeGift();
      const kora = fakeKora({ get: async () => ({ status: "success", amount: 25, currency: "USD" }) });
      const app = appWith(kora);

      await request(app).get(`/gifts/${gift.koraReference}`);
      const second = await request(app).get(`/gifts/${gift.koraReference}`);

      expect(second.body.gift.status).toBe("FUNDED");
      expect(kora.get).toHaveBeenCalledTimes(1);
      expect(await balance()).toBe(50_000);
    });
  });
});