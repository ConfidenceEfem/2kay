export class KoraApiError extends Error {
  constructor(
    message: string,
    public readonly status: number, // HTTP status, or 0 if we never got a response
    public readonly body?: unknown
  ) {
    super(message);
    this.name = "KoraApiError";
  }

  get isOutcomeUncertain(): boolean {
    return this.status === 0 || this.status >= 500;
  }
}

export interface KoraBalance {
  pending_balance: number;
  available_balance: number;
  issuing_balance?: number;
}

export type KoraBalances = Record<string, KoraBalance>;

export interface KoraBank {
  name: string;
  slug: string;
  code: string;
  country: string;
}

export interface KoraClientOptions {
  secretKey: string;
  baseUrl: string;
  fetchImpl?: typeof fetch; // tests pass a fake here
  timeoutMs?: number;
}

export type KoraClient = ReturnType<typeof createKoraClient>;

export function createKoraClient(options: KoraClientOptions) {
  const { secretKey, baseUrl, fetchImpl = fetch, timeoutMs = 15_000 } = options;
  const apiRoot = `${baseUrl.replace(/\/+$/, "")}/merchant/api/v1`;

  async function request<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    let response: Response;

    try {
      response = await fetchImpl(`${apiRoot}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${secretKey}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new KoraApiError("Could not reach Kora (network error or timeout)", 0);
    }

    const text = await response.text();

    let json: { status?: boolean; message?: string; data?: unknown } | undefined;
    try {
      json = JSON.parse(text);
    } catch {
      json = undefined;
    }

    if (!json) {
      throw new KoraApiError("Kora returned an unreadable response", response.status);
    }

    if (!response.ok || json.status === false) {
      throw new KoraApiError(
        json.message ?? `Kora request failed (HTTP ${response.status})`,
        response.status,
        json
      );
    }

    return json.data as T;
  }

  return {
    get: <T>(path: string) => request<T>("GET", path),
    post: <T>(path: string, body: unknown) => request<T>("POST", path, body),

    getBalances: () => request<KoraBalances>("GET", "/balances"),

    listBanks: (countryCode: string) =>
      request<KoraBank[]>("GET", `/misc/banks?countryCode=${encodeURIComponent(countryCode)}`),
  };
}