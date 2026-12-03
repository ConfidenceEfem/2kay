import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "./app.js";

describe("GET /health", () => {
  it("returns status ok", async () => {
    const res = await request(createApp()).get("/health");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
  });

  it("does not reveal that the server runs Express", async () => {
    const res = await request(createApp()).get("/health");

    expect(res.headers["x-powered-by"]).toBeUndefined();
  });
});

describe("CORS", () => {
  it("allows the configured frontend origin", async () => {
    const res = await request(createApp({ frontendUrl: "https://app.example.com" }))
      .get("/health")
      .set("Origin", "https://app.example.com");

    expect(res.headers["access-control-allow-origin"]).toBe("https://app.example.com");
  });

  it("does not grant access to any other origin", async () => {
    const res = await request(createApp({ frontendUrl: "https://app.example.com" }))
      .get("/health")
      .set("Origin", "https://evil.example.com");

    expect(res.headers["access-control-allow-origin"]).not.toBe("https://evil.example.com");
  });
});