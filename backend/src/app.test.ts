import { describe, it, expect, vi } from "vitest";
import request from "supertest";
import { createApp } from "./app.js";
import type { Db } from "./db/client.js";

describe("app", () => {
  it("answers the health check", async () => {
    const response = await request(createApp()).get("/health");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: "ok" });
  });

  it("does not advertise Express", async () => {
    const response = await request(createApp()).get("/health");
    expect(response.headers["x-powered-by"]).toBeUndefined();
  });

  it("allows the frontend origin through CORS", async () => {
    const app = createApp({ frontendUrl: "http://localhost:5173" });
    const response = await request(app).get("/health").set("Origin", "http://localhost:5173");

    expect(response.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
  });

  it("does not grant CORS to other origins", async () => {
    const app = createApp({ frontendUrl: "http://localhost:5173" });
    const response = await request(app).get("/health").set("Origin", "http://evil.example");

    expect(response.headers["access-control-allow-origin"]).not.toBe("http://evil.example");
  });

  it("returns a JSON 404 for unknown routes", async () => {
    const response = await request(createApp()).get("/nope");

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("NOT_FOUND");
  });

  it("returns a clear 400 for a broken JSON body", async () => {
    const response = await request(createApp())
      .post("/anything")
      .set("Content-Type", "application/json")
      .send("{bad json");

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_JSON");
  });

  it("hides internal error details from the caller and logs them instead", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const brokenDb = {
      user: {
        findUnique: () => {
          throw new Error("secret database detail");
        },
      },
    } as unknown as Db;

    const app = createApp({ db: brokenDb, jwt: { secret: "s".repeat(32), expiresInSeconds: 60 }, bcryptCost: 4 });
    const response = await request(app).post("/auth/login").send({ email: "a@b.com", password: "password123" });

    expect(response.status).toBe(500);
    expect(response.body.error.code).toBe("INTERNAL_ERROR");
    expect(JSON.stringify(response.body)).not.toContain("secret database detail");
    expect(logged).toHaveBeenCalled();

    logged.mockRestore();
  });
});