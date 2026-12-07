import { describe, it, expect, vi } from "vitest";
import { createKoraClient } from "./koraClient.js";

const SECRET = "sk_test_secret_value";
const PUBLIC = "pk_test_public_value";

function setup(options: { publicKey?: string } = {}) {
  const fetchMock = vi.fn<typeof fetch>(
    async () => new Response(JSON.stringify({ status: true, message: "ok", data: [] }), { status: 200 })
  );
  const kora = createKoraClient({ secretKey: SECRET, baseUrl: "https://kora.test", fetchImpl: fetchMock, ...options });
  return { kora, fetchMock };
}

const authorizationOf = (fetchMock: ReturnType<typeof setup>["fetchMock"], call = 0) =>
  (fetchMock.mock.calls[call]?.[1]?.headers as Record<string, string>).Authorization;

describe("which Kora key each call uses", () => {
  it("lists banks with the public key, never the secret key", async () => {
    const { kora, fetchMock } = setup({ publicKey: PUBLIC });

    await kora.listBanks("NG");

    expect(authorizationOf(fetchMock)).toBe(`Bearer ${PUBLIC}`);
    expect(authorizationOf(fetchMock)).not.toContain(SECRET);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe("https://kora.test/merchant/api/v1/misc/banks?countryCode=NG");
  });

  it("uses the secret key for everything else", async () => {
    const { kora, fetchMock } = setup({ publicKey: PUBLIC });

    await kora.getBalances();
    await kora.get("/charges/abc");
    await kora.post("/transactions/disburse", {});

    for (const call of [0, 1, 2]) expect(authorizationOf(fetchMock, call)).toBe(`Bearer ${SECRET}`);
  });

  it("lets a caller opt in to the public key for other endpoints", async () => {
    const { kora, fetchMock } = setup({ publicKey: PUBLIC });

    await kora.getWithPublicKey("/misc/anything");
    await kora.postWithPublicKey("/misc/other", { a: 1 });

    expect(authorizationOf(fetchMock, 0)).toBe(`Bearer ${PUBLIC}`);
    expect(authorizationOf(fetchMock, 1)).toBe(`Bearer ${PUBLIC}`);
  });

  it("fails clearly, and sends nothing, when the public key is missing", async () => {
    const { kora, fetchMock } = setup();

    expect(() => kora.listBanks("NG")).toThrow("KORA_PUBLIC_KEY is not set");
    expect(() => kora.getWithPublicKey("/x")).toThrow("KORA_PUBLIC_KEY is not set");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("still works without a public key for calls that don't need it", async () => {
    const { kora, fetchMock } = setup();

    await kora.getBalances();

    expect(authorizationOf(fetchMock)).toBe(`Bearer ${SECRET}`);
  });
});