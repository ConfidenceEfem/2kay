import { createHash } from "node:crypto";
import { describe, it, expect, vi, beforeAll, beforeEach, afterAll, afterEach } from "vitest";
import type { Db } from "../db/client.js";
import { createTestDb, hasTestDb, resetDb } from "../test/db.js";
import { fakeProvider, stateFrom } from "../test/claimProviders.js";
import { ClaimProviderError } from "./provider.js";
import { finishClaim, startClaim } from "./claimService.js";

const ADA = { username: "Ada.Lovelace", platformUserId: "tt_1" };

describe.skipIf(!hasTestDb)("claim service", () => {
  let db: Db;
  let userId: string;

  beforeAll(() => {
    db = createTestDb();
  });

  beforeEach(async () => {
    await resetDb(db);
    await db.pendingClaim.deleteMany();
    userId = (await db.user.create({ data: { email: "ada@example.com", passwordHash: "x" } })).id;
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await db.pendingClaim.deleteMany();
    await db.$disconnect();
  });

  const identityOf = (platform: "X" | "TIKTOK", username: string) =>
    db.socialIdentity.findUniqueOrThrow({ where: { platform_username: { platform, username } } });

  describe("startClaim", () => {
    it("returns the platform login address and remembers who started it", async () => {
      const { provider } = fakeProvider("TIKTOK", ADA);

      const { authorizationUrl } = await startClaim(db, { TIKTOK: provider }, userId, { platform: "TIKTOK", username: "@Ada.Lovelace" });

      const pending = await db.pendingClaim.findUniqueOrThrow({ where: { state: stateFrom(authorizationUrl) } });
      const identity = await identityOf("TIKTOK", "ada.lovelace");
      expect(pending).toMatchObject({ userId, identityId: identity.id, platform: "TIKTOK", codeVerifier: null });
    });

    it("keeps the PKCE secret for platforms that use it, and sends only its hash", async () => {
      const { provider } = fakeProvider("X", ADA);

      const { authorizationUrl } = await startClaim(db, { X: provider }, userId, { platform: "X", username: "ada_lovelace" });

      const challenge = new URL(authorizationUrl).searchParams.get("challenge");
      const pending = await db.pendingClaim.findUniqueOrThrow({ where: { state: stateFrom(authorizationUrl) } });
      expect(pending.codeVerifier).toBeTruthy();
      expect(createHash("sha256").update(pending.codeVerifier!).digest("base64url")).toBe(challenge);
      expect(authorizationUrl).not.toContain(pending.codeVerifier!);
    });

    it("creates the handle when nobody has gifted to it yet, and reuses it when they have", async () => {
      const { provider } = fakeProvider("TIKTOK", ADA);

      await startClaim(db, { TIKTOK: provider }, userId, { platform: "TIKTOK", username: "ada.lovelace" });
      await startClaim(db, { TIKTOK: provider }, userId, { platform: "TIKTOK", username: "@ADA.LOVELACE" });

      expect(await db.socialIdentity.count()).toBe(1);
    });

    it("gives every attempt its own state", async () => {
      const { provider } = fakeProvider("TIKTOK", ADA);
      const input = { platform: "TIKTOK", username: "ada.lovelace" };

      const first = await startClaim(db, { TIKTOK: provider }, userId, input);
      const second = await startClaim(db, { TIKTOK: provider }, userId, input);

      expect(stateFrom(first.authorizationUrl)).not.toBe(stateFrom(second.authorizationUrl));
    });

    it.each([
      ["no platform", { username: "ada" }],
      ["an unknown platform", { platform: "FACEBOOK", username: "ada" }],
      ["no username", { platform: "X" }],
      ["a blank username", { platform: "X", username: "  " }],
      ["a username with spaces", { platform: "X", username: "ada lovelace" }],
    ])("refuses %s", async (_label, input) => {
      const { provider } = fakeProvider("X", ADA);

      await expect(startClaim(db, { X: provider }, userId, input)).rejects.toMatchObject({ code: "INVALID_INPUT" });
      expect(await db.pendingClaim.count()).toBe(0);
    });

    it("refuses a platform that is not switched on", async () => {
      await expect(startClaim(db, {}, userId, { platform: "X", username: "ada_lovelace" })).rejects.toMatchObject({
        code: "PLATFORM_NOT_AVAILABLE",
      });
      expect(await db.socialIdentity.count()).toBe(0);
    });

    it("refuses a handle another account already holds", async () => {
      const other = await db.user.create({ data: { email: "other@example.com", passwordHash: "x" } });
      await db.socialIdentity.create({ data: { platform: "X", username: "ada_lovelace", userId: other.id } });
      const { provider } = fakeProvider("X", ADA);

      await expect(startClaim(db, { X: provider }, userId, { platform: "X", username: "ada_lovelace" })).rejects.toMatchObject({
        code: "IDENTITY_TAKEN",
      });
      expect(await db.pendingClaim.count()).toBe(0);
    });
  });

  describe("finishClaim", () => {
    const begin = async (platform: "X" | "TIKTOK", outcome: ConstructorParameters<typeof Error>[0] | typeof ADA | Error, username = "ada.lovelace") => {
      const { provider, completeLogin } = fakeProvider(platform, outcome as never);
      const providers = { [platform]: provider };
      const { authorizationUrl } = await startClaim(db, providers, userId, { platform, username });
      return { providers, completeLogin, state: stateFrom(authorizationUrl) };
    };

    it("attaches the handle and its balance to the account that started the claim", async () => {
      await db.socialIdentity.create({ data: { platform: "TIKTOK", username: "ada.lovelace", balanceKobo: 50_000 } });
      const { providers, state } = await begin("TIKTOK", ADA);

      const result = await finishClaim(db, providers, { platform: "TIKTOK", code: "code_1", state });

      expect(result).toEqual({ ok: true, platform: "TIKTOK", username: "ada.lovelace" });
      expect(await identityOf("TIKTOK", "ada.lovelace")).toMatchObject({
        userId,
        platformUserId: "tt_1",
        balanceKobo: 50_000,
      });
      expect((await identityOf("TIKTOK", "ada.lovelace")).verifiedAt).not.toBeNull();
      expect(await db.pendingClaim.count()).toBe(0);
    });

    it("hands the platform the code and the PKCE secret that was stored", async () => {
      const { providers, completeLogin, state } = await begin("X", { username: "ada.lovelace", platformUserId: "x_1" });
      const stored = await db.pendingClaim.findUniqueOrThrow({ where: { state } });

      await finishClaim(db, providers, { platform: "X", code: "code_1", state });

      expect(completeLogin).toHaveBeenCalledWith("code_1", stored.codeVerifier);
    });

    it("matches the username whatever its capitalisation", async () => {
      const { providers, state } = await begin("X", { username: "ADA.Lovelace", platformUserId: "x_1" });

      expect((await finishClaim(db, providers, { platform: "X", code: "c", state })).ok).toBe(true);
    });

    it("refuses when the platform account has a different username, and claims nothing", async () => {
      const { providers, state } = await begin("TIKTOK", { username: "someone_else", platformUserId: "tt_9" });

      expect(await finishClaim(db, providers, { platform: "TIKTOK", code: "c", state })).toEqual({
        ok: false,
        reason: "USERNAME_MISMATCH",
      });
      expect((await identityOf("TIKTOK", "ada.lovelace")).userId).toBeNull();
    });

    it("can be completed only once, even when the callback is replayed", async () => {
      const { providers, completeLogin, state } = await begin("TIKTOK", ADA);

      const first = await finishClaim(db, providers, { platform: "TIKTOK", code: "c", state });
      const replay = await finishClaim(db, providers, { platform: "TIKTOK", code: "c", state });

      expect(first.ok).toBe(true);
      expect(replay).toEqual({ ok: false, reason: "EXPIRED" });
      expect(completeLogin).toHaveBeenCalledTimes(1);
    });

    it("treats a state we never issued as expired, without calling the platform", async () => {
      const { provider, completeLogin } = fakeProvider("X", ADA);

      expect(await finishClaim(db, { X: provider }, { platform: "X", code: "c", state: "forged" })).toEqual({
        ok: false,
        reason: "EXPIRED",
      });
      expect(completeLogin).not.toHaveBeenCalled();
    });

    it("refuses a callback that arrives on a different platform than the one that was started", async () => {
      const { providers, state } = await begin("TIKTOK", ADA);
      const x = fakeProvider("X", ADA).provider;

      expect(await finishClaim(db, { ...providers, X: x }, { platform: "X", code: "c", state })).toEqual({
        ok: false,
        reason: "VERIFICATION_FAILED",
      });
      expect((await identityOf("TIKTOK", "ada.lovelace")).userId).toBeNull();
    });

    it("says so, without using up the login, when the platform is not switched on", async () => {
      const { state } = await begin("TIKTOK", ADA);

      expect(await finishClaim(db, {}, { platform: "TIKTOK", code: "c", state })).toEqual({
        ok: false,
        reason: "UNSUPPORTED_PLATFORM",
      });
      expect(await db.pendingClaim.count()).toBe(1);
    });

    it("reports a platform account with no username as its own problem", async () => {
      const { providers, state } = await begin("TIKTOK", new ClaimProviderError("NO_USERNAME", "no public username"));

      expect(await finishClaim(db, providers, { platform: "TIKTOK", code: "c", state })).toEqual({
        ok: false,
        reason: "NO_USERNAME",
      });
    });

    it.each([
      ["a platform error", new ClaimProviderError("EXCHANGE_FAILED", "invalid_grant")],
      ["an unexpected crash", new Error("boom")],
    ])("reports %s as a failed verification and logs the detail", async (_label, failure) => {
      const { providers, state } = await begin("TIKTOK", failure);

      expect(await finishClaim(db, providers, { platform: "TIKTOK", code: "c", state })).toEqual({
        ok: false,
        reason: "VERIFICATION_FAILED",
      });
      expect(console.error).toHaveBeenCalled();
      expect((await identityOf("TIKTOK", "ada.lovelace")).userId).toBeNull();
    });

    it("refuses when this platform account already belongs to another 2kay user", async () => {
      const other = await db.user.create({ data: { email: "other@example.com", passwordHash: "x" } });
      await db.socialIdentity.create({
        data: { platform: "TIKTOK", username: "old_name", userId: other.id, platformUserId: "tt_1", verifiedAt: new Date() },
      });
      const { providers, state } = await begin("TIKTOK", ADA);

      expect(await finishClaim(db, providers, { platform: "TIKTOK", code: "c", state })).toEqual({
        ok: false,
        reason: "IDENTITY_TAKEN",
      });
      expect((await identityOf("TIKTOK", "ada.lovelace")).userId).toBeNull();
    });

    it("refuses when the handle was verified earlier for a different platform account", async () => {
      await db.socialIdentity.create({
        data: { platform: "TIKTOK", username: "ada.lovelace", platformUserId: "someone_before", verifiedAt: new Date() },
      });
      const { providers, state } = await begin("TIKTOK", ADA);

      expect(await finishClaim(db, providers, { platform: "TIKTOK", code: "c", state })).toEqual({
        ok: false,
        reason: "IDENTITY_TAKEN",
      });
    });
  });
});