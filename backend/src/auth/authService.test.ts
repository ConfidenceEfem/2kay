import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import type { Db } from "../db/client.js";
import { createTestDb, hasTestDb, resetDb } from "../test/db.js";
import { AuthError, loginUser, registerUser } from "./authService.js";

const options = { bcryptCost: 4 };

describe.skipIf(!hasTestDb)("auth service", () => {
  let db: Db;

  beforeAll(() => {
    db = createTestDb();
  });

  beforeEach(async () => {
    await resetDb(db);
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  describe("registerUser", () => {
    it("creates a user and returns only the id and email", async () => {
      const user = await registerUser(db, { email: "ada@example.com", password: "password123" }, options);

      expect(Object.keys(user).sort()).toEqual(["email", "id"]);
      expect(user.email).toBe("ada@example.com");
    });

    it("stores a hash, never the plain password", async () => {
      await registerUser(db, { email: "ada@example.com", password: "password123" }, options);

      const stored = await db.user.findUniqueOrThrow({ where: { email: "ada@example.com" } });
      expect(stored.passwordHash).not.toContain("password123");
      expect(stored.passwordHash.startsWith("$2")).toBe(true);
    });

    it("saves the email trimmed and lowercased", async () => {
      await registerUser(db, { email: "  Ada@Example.COM ", password: "password123" }, options);
      expect(await db.user.count({ where: { email: "ada@example.com" } })).toBe(1);
    });

    it("refuses a second account with the same email, ignoring letter case", async () => {
      await registerUser(db, { email: "ada@example.com", password: "password123" }, options);

      await expect(
        registerUser(db, { email: "ADA@example.com", password: "another-password" }, options)
      ).rejects.toMatchObject({ code: "EMAIL_TAKEN" });

      expect(await db.user.count()).toBe(1);
    });

    it("lets only one of two simultaneous sign-ups with the same email through", async () => {
      const results = await Promise.allSettled([
        registerUser(db, { email: "ada@example.com", password: "password123" }, options),
        registerUser(db, { email: "ada@example.com", password: "password456" }, options),
      ]);

      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
      expect(rejected.reason).toBeInstanceOf(AuthError);
      expect(rejected.reason.code).toBe("EMAIL_TAKEN");
      expect(await db.user.count()).toBe(1);
    });

    it("rejects invalid input with readable messages and creates nothing", async () => {
      await expect(registerUser(db, { email: "nope", password: "short" }, options)).rejects.toMatchObject({
        code: "INVALID_INPUT",
      });

      const error = (await registerUser(db, { email: "nope", password: "short" }, options).catch((e) => e)) as AuthError;
      expect(error.issues.length).toBeGreaterThanOrEqual(2);
      expect(await db.user.count()).toBe(0);
    });
  });

  describe("loginUser", () => {
    beforeEach(async () => {
      await registerUser(db, { email: "ada@example.com", password: "password123" }, options);
    });

    it("logs in with the right email and password", async () => {
      const user = await loginUser(db, { email: "ada@example.com", password: "password123" }, options);
      expect(user.email).toBe("ada@example.com");
    });

    it("accepts the email in any letter case", async () => {
      const user = await loginUser(db, { email: " ADA@Example.com ", password: "password123" }, options);
      expect(user.email).toBe("ada@example.com");
    });

    it("rejects a wrong password", async () => {
      await expect(
        loginUser(db, { email: "ada@example.com", password: "wrong-password" }, options)
      ).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
    });

    it("gives exactly the same error for an unknown email as for a wrong password", async () => {
      const wrongPassword = await loginUser(db, { email: "ada@example.com", password: "nope-nope" }, options).catch(
        (e) => e
      );
      const unknownEmail = await loginUser(db, { email: "ghost@example.com", password: "nope-nope" }, options).catch(
        (e) => e
      );

      expect(unknownEmail).toBeInstanceOf(AuthError);
      expect(unknownEmail.code).toBe(wrongPassword.code);
      expect(unknownEmail.message).toBe(wrongPassword.message);
      expect(unknownEmail.issues).toEqual(wrongPassword.issues);
    });

    it("rejects malformed input", async () => {
      await expect(loginUser(db, { email: "bad", password: "" }, options)).rejects.toMatchObject({
        code: "INVALID_INPUT",
      });
    });
  });
});