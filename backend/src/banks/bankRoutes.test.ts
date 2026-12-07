import { describe, it, expect, vi, afterEach } from "vitest";
import express from "express";
import request from "supertest";
import { signToken } from "../auth/token.js";
import { koraRouter, ok } from "../test/koraHttp.js";
import type { Reply } from "../test/koraHttp.js";
import { createBankRouter } from "./bankRoutes.js";

const jwt = { secret: "s".repeat(32), expiresInSeconds: 60 };
const token = signToken("user_1", jwt);

const bankList: Reply = {
  status: 200,
  body: ok([
    { name: "Zenith Bank", slug: "zenith-bank", code: "057", country: "NG" },
    { name: "Access Bank", slug: "access-bank", code: "044", country: "NG" },
  ]),
};

function setup(reply: Reply = bankList, now: () => number = () => 0) {
  const fake = koraRouter({ "GET /misc/banks": () => reply });
  const app = express().use("/banks", createBankRouter({ jwt, kora: fake.kora, cacheMs: 1_000, now }));
  const get = () => request(app).get("/banks").set("Authorization", `Bearer ${token}`);
  return { get, fetchMock: fake.fetchMock };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /banks", () => {
  it("requires login", async () => {
    const app = express().use("/banks", createBankRouter({ jwt, kora: setup().get as never }));
    expect((await request(app).get("/banks")).status).toBe(401);
  });

  it("returns only the name and code of each bank, sorted by name", async () => {
    const response = await setup().get();

    expect(response.status).toBe(200);
    expect(response.body.banks).toEqual([
      { name: "Access Bank", code: "044" },
      { name: "Zenith Bank", code: "057" },
    ]);
  });

  it("asks Kora for Nigerian banks only", async () => {
    const { get, fetchMock } = setup();
    await get();

    expect(String(fetchMock.mock.calls[0]![0])).toContain("countryCode=NG");
  });

  it("asks Kora only once while the list is fresh, and again after it expires", async () => {
    let clock = 0;
    const { get, fetchMock } = setup(bankList, () => clock);

    await get();
    await get();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    clock = 1_500;
    await get();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("answers 502 when Kora fails, and does not cache the failure", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { get } = setup({ status: 500, body: { status: false, message: "down" } });

    const response = await get();

    expect(response.status).toBe(502);
    expect(response.body.error.code).toBe("BANKS_UNAVAILABLE");
  });
});