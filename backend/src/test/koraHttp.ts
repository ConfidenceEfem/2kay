import { vi } from "vitest";
import { createKoraClient } from "../kora/koraClient.js";

type FetchArgs = [string | URL | Request, RequestInit?];

export interface Reply {
  status: number;
  body: unknown;
}

export type Routes = Record<string, () => Reply | Promise<Reply>>;

function clientFor(fetchMock: ReturnType<typeof vi.fn>) {
  return createKoraClient({
    secretKey: "sk_test_x",
    publicKey: "pk_test_x",
    baseUrl: "https://kora.example.com",
    fetchImpl: fetchMock as unknown as typeof fetch,
  });
}

export function koraReturning(status: number, body: unknown) {
  const fetchMock = vi.fn(async (..._args: FetchArgs) => new Response(JSON.stringify(body), { status }));
  return { kora: clientFor(fetchMock), fetchMock };
}

export function koraUnreachable() {
  const fetchMock = vi.fn(async (..._args: FetchArgs): Promise<Response> => {
    throw new TypeError("fetch failed");
  });
  return { kora: clientFor(fetchMock), fetchMock };
}

// What our code actually sent to Kora in the first call
export function sentRequest(fetchMock: ReturnType<typeof vi.fn>) {
  const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
  return {
    url: String(url),
    method: init.method,
    body: init.body ? JSON.parse(init.body as string) : undefined,
  };
}

export const ok = (data: unknown) => ({ status: true, message: "ok", data });

function routeKey(input: unknown, init?: RequestInit) {
  const path = new URL(String(input)).pathname.replace("/merchant/api/v1", "");
  return `${init?.method ?? "GET"} ${path}`;
}

// A fake Kora with a different answer for each endpoint, e.g. "POST /transactions/disburse".
// A route may end in * to match any path that starts the same way.
// A route that throws behaves like a network failure.
export function koraRouter(routes: Routes) {
  const fetchMock = vi.fn(async (input: unknown, init?: RequestInit) => {
    const key = routeKey(input, init);
    const match = Object.keys(routes).find(
      (pattern) => pattern === key || (pattern.endsWith("*") && key.startsWith(pattern.slice(0, -1)))
    );

    if (!match) {
      return new Response(JSON.stringify({ status: false, message: `No fake route for ${key}` }), { status: 404 });
    }

    const reply = await routes[match]!();
    return new Response(JSON.stringify(reply.body), { status: reply.status });
  });

  return { kora: clientFor(fetchMock), fetchMock };
}

// The request bodies our code sent to one endpoint, in order
export function bodiesSentTo(fetchMock: ReturnType<typeof vi.fn>, key: string): any[] {
  return fetchMock.mock.calls
    .filter((call) => routeKey(call[0], call[1] as RequestInit | undefined) === key)
    .map((call) => JSON.parse(String((call[1] as RequestInit | undefined)?.body ?? "null")));
}