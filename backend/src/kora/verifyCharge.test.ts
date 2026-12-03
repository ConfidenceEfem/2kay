import { describe, it, expect, vi } from "vitest";
import { KoraApiError, createKoraClient } from "./koraClient.js";
import { verifyCharge } from "./verifyCharge.js";

type FetchArgs = [string | URL | Request, RequestInit?];

function clientWith(status: number, body: unknown) {
  const fetchMock = vi.fn(async (..._args: FetchArgs) => new Response(JSON.stringify(body), { status }));
  const kora = createKoraClient({
    secretKey: "sk_test_x",
    baseUrl: "https://kora.example.com",
    fetchImpl: fetchMock as unknown as typeof fetch,
  });
  return { kora, fetchMock };
}

describe("verifyCharge", () => {
  it("asks Kora about the charge by reference and returns the details", async () => {
    const { kora, fetchMock } = clientWith(200, {
      status: true,
      message: "ok",
      data: { reference: "2kay_gift_abc", status: "success", amount: 500, currency: "NGN" },
    });

    const result = await verifyCharge(kora, "2kay_gift_abc");

    expect(result).toEqual({ status: "success", amount: 500, currency: "NGN" });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe("https://kora.example.com/merchant/api/v1/charges/2kay_gift_abc");
    expect((init as RequestInit).method).toBe("GET");
  });

  it("escapes the reference so it can't alter the URL", async () => {
    const { kora, fetchMock } = clientWith(200, { status: true, message: "ok", data: { status: "pending" } });

    await verifyCharge(kora, "a/b?c=d");

    expect(String(fetchMock.mock.calls[0]![0])).toContain("/charges/a%2Fb%3Fc%3Dd");
  });

  it("throws when the response has no status", async () => {
    const { kora } = clientWith(200, { status: true, message: "ok", data: {} });
    await expect(verifyCharge(kora, "ref")).rejects.toBeInstanceOf(KoraApiError);
  });

  it("passes Kora's errors through", async () => {
    const { kora } = clientWith(404, { status: false, message: "Charge not found" });
    await expect(verifyCharge(kora, "ref")).rejects.toMatchObject({ status: 404, message: "Charge not found" });
  });
});