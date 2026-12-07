import { describe, it, expect, vi } from "vitest";
import { createKoraClient, KoraApiError } from "./koraClient.js";

const SECRET = "sk_test_super_secret";
const BASE = "https://kora.example.com";

type FetchArgs = [string | URL | Request, RequestInit?];

function fakeFetch(status: number, body: unknown) {
  return vi.fn(
    async (..._args: FetchArgs) =>
      new Response(typeof body === "string" ? body : JSON.stringify(body), { status })
  );
}

function clientWith(fetchMock: ReturnType<typeof fakeFetch>) {
  return createKoraClient({
    secretKey: SECRET,
    baseUrl: BASE,
    fetchImpl: fetchMock as unknown as typeof fetch,
  });
}

describe("createKoraClient", () => {
  it("calls the balances endpoint with the secret key and returns the data", async () => {
    const fetchMock = fakeFetch(200, {
      status: true,
      message: "ok",
      data: { NGN: { pending_balance: 0, available_balance: 5000 } },
    });

    const balances = await clientWith(fetchMock).getBalances();

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`${BASE}/merchant/api/v1/balances`);
    expect(init?.method).toBe("GET");
    expect((init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${SECRET}`);
    expect(balances.NGN?.available_balance).toBe(5000);
  });

  it("tolerates a trailing slash on the base URL", async () => {
    const fetchMock = fakeFetch(200, { status: true, data: [] });
    const client = createKoraClient({
      secretKey: SECRET,
      publicKey: "pk_test_public",
      baseUrl: `${BASE}/`,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    await client.listBanks("NG");

    expect(fetchMock.mock.calls[0]![0]).toBe(`${BASE}/merchant/api/v1/misc/banks?countryCode=NG`);
  });

  it("sends a JSON body on POST", async () => {
    const fetchMock = fakeFetch(200, { status: true, data: { ok: true } });

    await clientWith(fetchMock).post("/something", { amount: 100 });

    const [, init] = fetchMock.mock.calls[0]!;
    expect(init?.method).toBe("POST");
    expect(init?.body).toBe(JSON.stringify({ amount: 100 }));
  });

  it("throws a KoraApiError carrying Kora's message and status on a 4xx", async () => {
    const fetchMock = fakeFetch(401, { status: false, message: "Invalid secret key" });

    const error = await clientWith(fetchMock)
      .getBalances()
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(KoraApiError);
    expect((error as KoraApiError).message).toBe("Invalid secret key");
    expect((error as KoraApiError).status).toBe(401);
    expect((error as KoraApiError).isOutcomeUncertain).toBe(false);
  });

  it("throws when Kora answers 200 but says status: false", async () => {
    const fetchMock = fakeFetch(200, { status: false, message: "Something went wrong" });

    await expect(clientWith(fetchMock).getBalances()).rejects.toThrow("Something went wrong");
  });

  it("throws a clear error when the response is not JSON", async () => {
    const fetchMock = fakeFetch(502, "<html>Bad gateway</html>");

    const error = await clientWith(fetchMock)
      .getBalances()
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(KoraApiError);
    expect((error as KoraApiError).message).toBe("Kora returned an unreadable response");
    expect((error as KoraApiError).isOutcomeUncertain).toBe(true);
  });

  it("marks a 5xx as outcome-uncertain", async () => {
    const fetchMock = fakeFetch(500, { status: false, message: "Server error" });

    const error = await clientWith(fetchMock)
      .getBalances()
      .catch((e: unknown) => e);

    expect((error as KoraApiError).isOutcomeUncertain).toBe(true);
  });

  it("turns a network failure into an outcome-uncertain KoraApiError", async () => {
    const fetchMock = vi.fn(async (..._args: FetchArgs): Promise<Response> => {
      throw new TypeError("fetch failed");
    });

    const error = await clientWith(fetchMock as unknown as ReturnType<typeof fakeFetch>)
      .getBalances()
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(KoraApiError);
    expect((error as KoraApiError).status).toBe(0);
    expect((error as KoraApiError).isOutcomeUncertain).toBe(true);
  });

  it("never puts the secret key in an error message", async () => {
    const failing = fakeFetch(401, { status: false, message: "Invalid secret key" });
    const unreachable = vi.fn(async (..._args: FetchArgs): Promise<Response> => {
      throw new Error(`boom ${SECRET}`);
    });

    const a = await clientWith(failing).getBalances().catch((e: unknown) => e);
    const b = await clientWith(unreachable as unknown as ReturnType<typeof fakeFetch>)
      .getBalances()
      .catch((e: unknown) => e);

    expect((a as Error).message).not.toContain(SECRET);
    expect((b as Error).message).not.toContain(SECRET);
  });
});