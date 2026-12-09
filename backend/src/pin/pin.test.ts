import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import request from "supertest";
import { createApp } from "../app.js";
import type { Db } from "../db/client.js";
import type { KoraClient } from "../kora/koraClient.js";
import { createTestDb, hasTestDb, resetDb } from "../test/db.js";
import { MAX_PIN_FAILURES } from "./pinService.js";

const jwt = { secret: "s".repeat(32), expiresInSeconds: 60 };
const PASSWORD = "correct-horse-battery";

describe.skipIf(!hasTestDb)("withdrawal PIN", () => {
  let db: Db;
  let token: string;

  beforeAll(() => {
    db = createTestDb();
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  const app = () =>
    createApp({ db, jwt, bcryptCost: 4, kora: {} as KoraClient, koraSecretKey: "k", backendUrl: "https://api.example.com", frontendUrl: "http://localhost:5173", requirePin: true });
  const auth = (req: request.Test) => req.set("Authorization", `Bearer ${token}`);
  const setPin = (pin: string, password = PASSWORD) => auth(request(app()).post("/pin")).send({ pin, password });
  const withdraw = (pin?: string) => auth(request(app()).post("/withdrawals")).send({ pin });

  beforeEach(async () => {
    await resetDb(db);
    const registered = await request(app()).post("/auth/register").send({ email: "ada@example.com", password: PASSWORD });
    token = registered.body.token;
  });

  it("starts without a PIN, and sets one only with the right password and 4 digits", async () => {
    expect((await auth(request(app()).get("/pin"))).body).toEqual({ hasPin: false });

    expect((await setPin("1234", "wrong-password")).status).toBe(403);
    expect((await setPin("12345")).status).toBe(400);
    expect((await setPin("12ab")).status).toBe(400);
    expect((await auth(request(app()).get("/pin"))).body).toEqual({ hasPin: false });

    expect((await setPin("1234")).status).toBe(200);
    expect((await auth(request(app()).get("/pin"))).body).toEqual({ hasPin: true });
  });

  it("never stores the PIN itself", async () => {
    await setPin("1234");
    const user = await db.user.findFirstOrThrow();
    expect(user.pinHash).not.toBeNull();
    expect(user.pinHash).not.toContain("1234");
  });

  it("refuses a withdrawal until a PIN is set", async () => {
    const response = await withdraw("1234");
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("PIN_REQUIRED");
  });

  it("refuses a wrong or missing PIN, and lets the right one through to the normal checks", async () => {
    await setPin("1234");

    expect((await withdraw("9999")).body.error.code).toBe("PIN_INVALID");
    expect((await withdraw()).body.error.code).toBe("PIN_INVALID");

    // The right PIN passes the gate, so the request reaches the usual validation instead
    const through = await withdraw("1234");
    expect(through.status).toBe(400);
    expect(through.body.error.code).toBe("INVALID_INPUT");
  });

  it("locks after too many wrong PINs, even for the right one, and does not sign the person out", async () => {
    await setPin("1234");

    for (let i = 0; i < MAX_PIN_FAILURES - 1; i++) expect((await withdraw("0000")).body.error.code).toBe("PIN_INVALID");

    const locked = await withdraw("0000");
    expect(locked.status).toBe(429);
    expect(locked.body.error.code).toBe("PIN_LOCKED");

    expect((await withdraw("1234")).status).toBe(429);
    expect((await auth(request(app()).get("/pin"))).status).toBe(200);
  });

  it("a right PIN resets the count of wrong tries", async () => {
    await setPin("1234");

    for (let i = 0; i < MAX_PIN_FAILURES - 1; i++) await withdraw("0000");
    expect((await withdraw("1234")).status).toBe(400);

    for (let i = 0; i < MAX_PIN_FAILURES - 1; i++) expect((await withdraw("0000")).body.error.code).toBe("PIN_INVALID");
  });
});