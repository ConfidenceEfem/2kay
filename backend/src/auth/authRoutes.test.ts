import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import request from "supertest";
import { createApp } from "../app.js";
import type { Db } from "../db/client.js";
import { createTestDb, hasTestDb, resetDb } from "../test/db.js";
import { verifyToken } from "./token.js";

const secret = "s".repeat(32);

describe.skipIf(!hasTestDb)("auth routes", () => {
  let db: Db;
  let app: ReturnType<typeof createApp>;

  beforeAll(() => {
    db = createTestDb();
    app = createApp({ db, jwt: { secret, expiresInSeconds: 60 }, bcryptCost: 4 });
  });

  beforeEach(async () => {
    await resetDb(db);
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  const register = (email = "ada@example.com", password = "password123") =>
    request(app).post("/auth/register").send({ email, password });

  describe("POST /auth/register", () => {
    it("creates the account and returns a working token", async () => {
      const response = await register();

      expect(response.status).toBe(201);
      expect(response.body.user.email).toBe("ada@example.com");
      expect(verifyToken(response.body.token, secret)).toEqual({ userId: response.body.user.id });
    });

    it("never returns the password or its hash", async () => {
      const response = await register();

      expect(JSON.stringify(response.body)).not.toContain("password123");
      expect(JSON.stringify(response.body)).not.toContain("passwordHash");
      expect(JSON.stringify(response.body)).not.toContain("$2");
    });

    it("returns 409 for an email that is already registered", async () => {
      await register();
      const response = await register("ADA@example.com");

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe("EMAIL_TAKEN");
    });

    it("returns 400 with readable issues for bad input", async () => {
      const response = await register("nope", "short");

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe("INVALID_INPUT");
      expect(response.body.error.issues.length).toBeGreaterThanOrEqual(2);
    });

    it("returns 400 when the body is missing entirely", async () => {
      const response = await request(app).post("/auth/register");
      expect(response.status).toBe(400);
    });
  });

  describe("POST /auth/login", () => {
    beforeEach(async () => {
      await register();
    });

    it("returns a token for correct credentials", async () => {
      const response = await request(app).post("/auth/login").send({ email: "ada@example.com", password: "password123" });

      expect(response.status).toBe(200);
      expect(verifyToken(response.body.token, secret)?.userId).toBe(response.body.user.id);
    });

    it("returns the same 401 body for a wrong password and an unknown email", async () => {
      const wrongPassword = await request(app).post("/auth/login").send({ email: "ada@example.com", password: "wrong-pass" });
      const unknownEmail = await request(app).post("/auth/login").send({ email: "ghost@example.com", password: "wrong-pass" });

      expect(wrongPassword.status).toBe(401);
      expect(unknownEmail.status).toBe(401);
      expect(unknownEmail.body).toEqual(wrongPassword.body);
    });
  });

  describe("GET /auth/me", () => {
    it("returns the logged-in user", async () => {
      const { body } = await register();

      const response = await request(app).get("/auth/me").set("Authorization", `Bearer ${body.token}`);

      expect(response.status).toBe(200);
      expect(response.body.user).toEqual({ id: body.user.id, email: "ada@example.com", kycVerified: false });
    });

    it("returns 401 without a token", async () => {
      expect((await request(app).get("/auth/me")).status).toBe(401);
    });

    it("returns 401 for a garbage token", async () => {
      const response = await request(app).get("/auth/me").set("Authorization", "Bearer garbage");
      expect(response.status).toBe(401);
    });

    it("returns 401 when the token is valid but the user no longer exists", async () => {
      const { body } = await register();
      await db.user.delete({ where: { id: body.user.id } });

      const response = await request(app).get("/auth/me").set("Authorization", `Bearer ${body.token}`);
      expect(response.status).toBe(401);
    });
  });
});