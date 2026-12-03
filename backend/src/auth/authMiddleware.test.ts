import { describe, it, expect } from "vitest";
import express from "express";
import request from "supertest";
import { getUserId, requireAuth } from "./authMiddleware.js";
import { signToken } from "./token.js";

const secret = "s".repeat(32);

function buildApp() {
  const app = express();
  app.get("/private", requireAuth(secret), (_req, res) => {
    res.json({ userId: getUserId(res) });
  });
  return app;
}

describe("requireAuth", () => {
  it("lets a valid token through and exposes the user id", async () => {
    const token = signToken("user_1", { secret, expiresInSeconds: 60 });

    const response = await request(buildApp()).get("/private").set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ userId: "user_1" });
  });

  it("rejects a request with no Authorization header", async () => {
    const response = await request(buildApp()).get("/private");

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("UNAUTHORIZED");
  });

  it("rejects the wrong scheme and malformed headers", async () => {
    const token = signToken("user_1", { secret, expiresInSeconds: 60 });

    expect((await request(buildApp()).get("/private").set("Authorization", `Basic ${token}`)).status).toBe(401);
    expect((await request(buildApp()).get("/private").set("Authorization", token)).status).toBe(401);
    expect((await request(buildApp()).get("/private").set("Authorization", "Bearer")).status).toBe(401);
  });

  it("rejects an expired token", async () => {
    const token = signToken("user_1", { secret, expiresInSeconds: -10 });

    const response = await request(buildApp()).get("/private").set("Authorization", `Bearer ${token}`);
    expect(response.status).toBe(401);
  });

  it("rejects a token signed with another secret", async () => {
    const token = signToken("user_1", { secret: "z".repeat(32), expiresInSeconds: 60 });

    const response = await request(buildApp()).get("/private").set("Authorization", `Bearer ${token}`);
    expect(response.status).toBe(401);
  });
});