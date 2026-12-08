import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../app.js";
import { signToken } from "../auth/token.js";
import type { Db } from "../db/client.js";
import type { KoraClient } from "../kora/koraClient.js";
import type { LimitRule, RateLimitConfig } from "./rateLimit.js";

const jwt = { secret: "s".repeat(32), expiresInSeconds: 60 };

// Just enough database for the routes below to answer: no user exists, and sign-up always finds a duplicate
const fakeDb = {
  user: {
    findUnique: async () => null,
    create: async () => {
      throw Object.assign(new Error("duplicate"), { code: "P2002" });
    },
  },
} as unknown as Db;
const fakeKora = {} as unknown as KoraClient;

const rule = (limit: number, windowMs = 60_000): LimitRule => ({ windowMs, limit });

const limits = (overrides: Partial<RateLimitConfig> = {}): RateLimitConfig => ({
  login: rule(3),
  register: rule(3),
  bvn: rule(2),
  withdrawal: rule(2),
    gift: rule(2),
  claim: rule(2),
  api: rule(1_000),
  ...overrides,
});

const build = (rateLimits?: RateLimitConfig, extra: object = {}) =>
  createApp({
    db: fakeDb,
    jwt,
    kora: fakeKora,
    koraSecretKey: "k",
    frontendUrl: "http://localhost:5173",
    backendUrl: "https://api.example.com",
    bcryptCost: 4,
    rateLimits,
    ...extra,
  });

const login = (app: ReturnType<typeof createApp>, forwardedFor?: string) => {
  const req = request(app).post("/auth/login");
  if (forwardedFor) req.set("X-Forwarded-For", forwardedFor);
  return req.send({ email: "a@example.com", password: "password123" });
};

const asUser = (id: string) => `Bearer ${signToken(id, jwt)}`;

describe("login and register limits", () => {
  it("blocks a client after too many login attempts, and says when to retry", async () => {
    const app = build(limits());

    for (let i = 0; i < 3; i++) expect((await login(app)).status).toBe(401);

    const blocked = await login(app);
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe("RATE_LIMITED");
    expect(blocked.headers["retry-after"]).toBeDefined();
  });

  it("gives registration its own allowance", async () => {
    const app = build(limits());
    for (let i = 0; i < 4; i++) await login(app);

    const register = await request(app).post("/auth/register").send({ email: "a@example.com", password: "password123" });

    expect(register.status).toBe(409); // reached the route: not blocked
  });

  it("lets a client try again once the window has passed", async () => {
    const app = build(limits({ login: rule(2, 200) }));
    await login(app);
    await login(app);
    expect((await login(app)).status).toBe(429);

    await new Promise((resolve) => setTimeout(resolve, 300));

    expect((await login(app)).status).toBe(401);
  });

  it("counts each real client separately when a proxy sits in front", async () => {
    const app = build(limits(), { trustProxy: 1 });

    for (let i = 0; i < 3; i++) await login(app, "203.0.113.1");
    expect((await login(app, "203.0.113.1")).status).toBe(429);

    expect((await login(app, "203.0.113.2")).status).toBe(401); // a different person is not blocked
  });
});

describe("per-user limits", () => {
  const badBvn = (app: ReturnType<typeof createApp>, user: string) =>
    request(app).post("/kyc/bvn").set("Authorization", asUser(user)).send({});

  const badWithdrawal = (app: ReturnType<typeof createApp>, user: string) =>
    request(app).post("/withdrawals").set("Authorization", asUser(user)).send({});

  it("limits BVN checks per user, not per address", async () => {
    const app = build(limits());

    expect((await badBvn(app, "user_a")).status).toBe(400);
    expect((await badBvn(app, "user_a")).status).toBe(400);
    expect((await badBvn(app, "user_a")).status).toBe(429);

    // Same address, different user: unaffected
    expect((await badBvn(app, "user_b")).status).toBe(400);
  });

  it("only limits the BVN check itself, not looking at one's own status", async () => {
    const app = build(limits());
    for (let i = 0; i < 3; i++) await badBvn(app, "user_a");

    const status = await request(app).get("/kyc").set("Authorization", asUser("user_a"));

    expect(status.status).not.toBe(429);
  });

  it("does not let strangers use up a real user's allowance", async () => {
    const app = build(limits());

    for (let i = 0; i < 5; i++) {
      expect((await request(app).post("/kyc/bvn").send({})).status).toBe(401);
    }

    expect((await badBvn(app, "user_a")).status).toBe(400);
  });

  it("limits withdrawals per user", async () => {
    const app = build(limits());

    expect((await badWithdrawal(app, "user_a")).status).toBe(400);
    expect((await badWithdrawal(app, "user_a")).status).toBe(400);
    expect((await badWithdrawal(app, "user_a")).status).toBe(429);
    expect((await badWithdrawal(app, "user_b")).status).toBe(400);
  });
});

describe("general limit", () => {
  it("limits ordinary requests, but never the health check or Kora's webhooks", async () => {
    const app = build(limits({ api: rule(3) }));

    for (let i = 0; i < 3; i++) expect((await request(app).get("/nope")).status).toBe(404);
    expect((await request(app).get("/nope")).status).toBe(429);

    for (let i = 0; i < 6; i++) expect((await request(app).get("/health")).status).toBe(200);
    for (let i = 0; i < 6; i++) {
      const webhook = await request(app).post("/webhooks/kora").send({ event: "x", data: {} });
      expect(webhook.status).toBe(401); // rejected for its signature: never for rate
    }
  });
});

describe("when limits are not configured", () => {
  it("never blocks", async () => {
    const app = build(undefined);

    for (let i = 0; i < 20; i++) expect((await login(app)).status).toBe(401);
  });
});

describe("gift limit", () => {
  it("blocks a client that starts too many gifts", async () => {
    const app = build(limits());

    for (let i = 0; i < 2; i++) expect((await request(app).post("/gifts").send({})).status).toBe(400);

    const blocked = await request(app).post("/gifts").send({});
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe("RATE_LIMITED");
  });
});