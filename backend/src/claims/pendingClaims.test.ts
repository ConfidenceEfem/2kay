import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import type { Db } from "../db/client.js";
import { createTestDb, hasTestDb } from "../test/db.js";
import { CLAIM_TTL_MS, savePendingClaim, takePendingClaim } from "./pendingClaims.js";

const claim = { state: "state_1", userId: "user_1", identityId: "identity_1", platform: "X" as const, codeVerifier: "verifier_1" };

describe.skipIf(!hasTestDb)("pending claims", () => {
  let db: Db;

  beforeAll(() => {
    db = createTestDb();
  });

  beforeEach(async () => {
    await db.pendingClaim.deleteMany();
  });

  afterAll(async () => {
    await db.pendingClaim.deleteMany();
    await db.$disconnect();
  });

  it("gives back what was saved", async () => {
    await savePendingClaim(db, claim);

    expect(await takePendingClaim(db, "state_1")).toEqual(claim);
  });

  it("works without a code verifier", async () => {
    await savePendingClaim(db, { ...claim, platform: "TIKTOK", codeVerifier: undefined });

    expect(await takePendingClaim(db, "state_1")).toEqual({ ...claim, platform: "TIKTOK", codeVerifier: undefined });
  });

  it("can be taken only once", async () => {
    await savePendingClaim(db, claim);

    expect(await takePendingClaim(db, "state_1")).not.toBeNull();
    expect(await takePendingClaim(db, "state_1")).toBeNull();
  });

  it("lets exactly one of two simultaneous requests take it", async () => {
    await savePendingClaim(db, claim);

    const results = await Promise.all([takePendingClaim(db, "state_1"), takePendingClaim(db, "state_1")]);

    expect(results.filter((result) => result !== null)).toHaveLength(1);
  });

  it("returns null for a state we never issued", async () => {
    expect(await takePendingClaim(db, "never_issued")).toBeNull();
  });

  it("returns null after it expires, and still uses it up", async () => {
    const start = new Date("2026-12-07T10:00:00Z");
    await savePendingClaim(db, claim, start);

    expect(await takePendingClaim(db, "state_1", new Date(start.getTime() + CLAIM_TTL_MS + 1_000))).toBeNull();
    expect(await db.pendingClaim.count()).toBe(0);
  });

  it("is still valid just before it expires", async () => {
    const start = new Date("2026-12-07T10:00:00Z");
    await savePendingClaim(db, claim, start);

    expect(await takePendingClaim(db, "state_1", new Date(start.getTime() + CLAIM_TTL_MS - 1_000))).not.toBeNull();
  });

  it("clears expired logins whenever a new one starts", async () => {
    const longAgo = new Date(Date.now() - 60 * 60 * 1000);
    await savePendingClaim(db, { ...claim, state: "old" }, longAgo);

    await savePendingClaim(db, { ...claim, state: "fresh" });

    expect(await db.pendingClaim.count({ where: { state: "old" } })).toBe(0);
    expect(await db.pendingClaim.count({ where: { state: "fresh" } })).toBe(1);
  });
});