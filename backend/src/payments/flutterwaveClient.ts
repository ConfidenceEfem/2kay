import { PaymentProviderError } from "./errors.js";

export interface FlutterwaveClientOptions {
  secretKey: string;
  baseUrl: string; // https://api.flutterwave.com: test and live use the same address, the key decides which
  fetchImpl?: typeof fetch; // tests pass a fake here
  timeoutMs?: number;
}

export type FlutterwaveClient = ReturnType<typeof createFlutterwaveClient>;

export function createFlutterwaveClient(options: FlutterwaveClientOptions) {
  const { secretKey, baseUrl, fetchImpl = fetch, timeoutMs = 15_000 } = options;
  const root = baseUrl.replace(/\/+$/, "");

  async function request<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    let response: Response;

    try {
      response = await fetchImpl(`${root}${path}`, {
        method,
        headers: { Authorization: `Bearer ${secretKey}`, "Content-Type": "application/json", Accept: "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new PaymentProviderError("Could not reach Flutterwave (network error or timeout)", 0);
    }

    let json: { status?: string; message?: string; data?: unknown } | undefined;
    try {
      json = JSON.parse(await response.text());
    } catch {
      json = undefined;
    }

    if (!json) throw new PaymentProviderError("Flutterwave returned an unreadable response", response.status);

    if (!response.ok || json.status === "error") {
      throw new PaymentProviderError(json.message ?? `Flutterwave request failed (HTTP ${response.status})`, response.status, json);
    }

    return json.data as T;
  }

  return {
    get: <T>(path: string) => request<T>("GET", path),
    post: <T>(path: string, body: unknown) => request<T>("POST", path, body),
  };
}