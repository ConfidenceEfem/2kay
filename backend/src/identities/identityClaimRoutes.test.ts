import { describe, it, expect, vi, beforeAll, beforeEach, afterAll, afterEach } from "vitest";
import request from "supertest";
import { createApp } from "../app.js";
import { signToken } from "../auth/token.js";
import { ClaimProviderError } from "../claims/provider.js";
import type { Db } from "../db/client.js";
import { fakeProvider, stateFrom } from "../test/claimProviders.js";
import { createTestDb, hasTestDb, resetDb } from "../test/db.js";

const jwt = { secret: "s".repeat(32), expiresInSeconds: 60 };
const FRONTEND = "http://localhost:5173";
const ADA = { username: "Ada.Lovelace", platformUserId: "tt_1" };

describe.skipIf(!hasTestDb)("claim routes", () => {
  let db: Db;
  let token: string;
  let userId: string;

  beforeAll(() => {
    db = createTestDb();
  });

  beforeEach(async () => {
    await resetDb(db);
    await db.pendingClaim.deleteMany();
    const user = await db.user.create({ data: { email: "ada@example.com", passwordHash: "x" } });
    userId = user.id;
    token = signToken(user.id, jwt);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await db.pendingClaim.deleteMany();
    await db.$disconnect();
  });

  const tiktokApp = (outcome: typeof ADA | Error = ADA) =>
    createApp({ db, jwt, frontendUrl: FRONTEND, claimProviders: { TIKTOK: fakeProvider("TIKTOK", outcome).provider } });

  const start = (app: ReturnType<typeof createApp>, body: object = { platform: "TIKTOK", username: "ada.lovelace" }) =>
    request(app).post("/identities/claim/start").set("Authorization", `Bearer ${token}`).send(body);

  const destination = (location: string) => {
    const url = new URL(location);
    return { path: url.pathname, params: Object.fromEntries(url.searchParams), origin: url.origin };
  };

  describe("POST /identities/claim/start", () => {
    it("requires login", async () => {
      const response = await request(tiktokApp()).post("/identities/claim/start").send({ platform: "TIKTOK", username: "ada" });

      expect(response.status).toBe(401);
    });

    it("returns the platform login address", async () => {
      const response = await start(tiktokApp());

      expect(response.status).toBe(200);
      expect(response.body.authorizationUrl).toContain("https://login.example/tiktok?state=");
    });

    it("answers 400 for a bad handle", async () => {
      const response = await start(tiktokApp(), { platform: "TIKTOK", username: "not valid!" });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe("INVALID_INPUT");
    });

    it("answers 503 for a platform that is not switched on", async () => {
      const response = await start(tiktokApp(), { platform: "X", username: "ada_lovelace" });

      expect(response.status).toBe(503);
      expect(response.body.error.code).toBe("PLATFORM_NOT_AVAILABLE");
    });

    it("answers 409 for a handle another account holds", async () => {
      const other = await db.user.create({ data: { email: "other@example.com", passwordHash: "x" } });
      await db.socialIdentity.create({ data: { platform: "TIKTOK", username: "ada.lovelace", userId: other.id } });

      const response = await start(tiktokApp());

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe("IDENTITY_TAKEN");
    });
  });

  describe("GET /identities/claim/callback/:platform", () => {
    const callback = (app: ReturnType<typeof createApp>, platform: string, query: string) =>
      request(app).get(`/identities/claim/callback/${platform}${query}`);

    it("needs no login, claims the handle for whoever started it, and redirects to the success page", async () => {
      const app = tiktokApp();
      const state = stateFrom((await start(app)).body.authorizationUrl);

      const response = await callback(app, "tiktok", `?code=code_1&state=${state}`);

      expect(response.status).toBe(302);
      expect(destination(response.headers.location!)).toEqual({
        origin: FRONTEND,
        path: "/claim/success",
        params: { platform: "TIKTOK", username: "ada.lovelace" },
      });
      expect((await db.socialIdentity.findFirstOrThrow({ where: { username: "ada.lovelace" } })).userId).toBe(userId);
    });

    it("never puts the code, the state or any token in the address it redirects to", async () => {
      const app = tiktokApp();
      const state = stateFrom((await start(app)).body.authorizationUrl);

      const response = await callback(app, "tiktok", `?code=secret_code_1&state=${state}`);

      expect(response.headers.location).not.toContain("secret_code_1");
      expect(response.headers.location).not.toContain(state);
    });

    it("shows the claimed handle in the list of identities afterwards", async () => {
      const app = tiktokApp();
      const state = stateFrom((await start(app)).body.authorizationUrl);
      await callback(app, "tiktok", `?code=code_1&state=${state}`);

      const list = await request(app).get("/identities").set("Authorization", `Bearer ${token}`);

      expect(list.body.identities).toMatchObject([{ platform: "TIKTOK", username: "ada.lovelace" }]);
    });

    it.each([
      ["a missing code", "?state=abc", "MISSING_PARAMS"],
      ["a missing state", "?code=abc", "MISSING_PARAMS"],
      ["nothing at all", "", "MISSING_PARAMS"],
      ["the person pressing cancel", "?error=access_denied&state=abc", "ACCESS_DENIED"],
      ["a state we never issued", "?code=abc&state=forged", "EXPIRED"],
    ])("redirects to the error page for %s", async (_label, query, reason) => {
      const response = await callback(tiktokApp(), "tiktok", query);

      expect(response.status).toBe(302);
      expect(destination(response.headers.location!)).toEqual({ origin: FRONTEND, path: "/claim/error", params: { reason } });
    });

    it("redirects to the error page for an unknown platform", async () => {
      const response = await callback(tiktokApp(), "myspace", "?code=a&state=b");

      expect(destination(response.headers.location!).params).toEqual({ reason: "UNSUPPORTED_PLATFORM" });
    });

    it("redirects with a short reason when the platform account is a different handle", async () => {
      const app = tiktokApp({ username: "someone_else", platformUserId: "tt_9" });
      const state = stateFrom((await start(app)).body.authorizationUrl);

      const response = await callback(app, "tiktok", `?code=c&state=${state}`);

      expect(destination(response.headers.location!).params).toEqual({ reason: "USERNAME_MISMATCH" });
    });

    it("redirects with a short reason, and none of the platform's wording, when the platform fails", async () => {
      const app = tiktokApp(new ClaimProviderError("EXCHANGE_FAILED", "invalid_grant: Code expired"));
      const state = stateFrom((await start(app)).body.authorizationUrl);

      const response = await callback(app, "tiktok", `?code=c&state=${state}`);

      expect(destination(response.headers.location!).params).toEqual({ reason: "VERIFICATION_FAILED" });
      expect(response.headers.location).not.toContain("invalid_grant");
    });

    it("cannot be replayed", async () => {
      const app = tiktokApp();
      const state = stateFrom((await start(app)).body.authorizationUrl);

      await callback(app, "tiktok", `?code=c&state=${state}`);
      const replay = await callback(app, "tiktok", `?code=c&state=${state}`);

      expect(destination(replay.headers.location!).params).toEqual({ reason: "EXPIRED" });
    });

    it("answers 503 instead of redirecting when no frontend address is configured", async () => {
      const app = createApp({ db, jwt, claimProviders: { TIKTOK: fakeProvider("TIKTOK", ADA).provider } });

      const response = await request(app).get("/identities/claim/callback/tiktok?code=a&state=b");

      expect(response.status).toBe(503);
    });
  });

  it("keeps the other identity routes behind login", async () => {
    expect((await request(tiktokApp()).get("/identities")).status).toBe(401);
  });
});