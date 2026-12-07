import { vi } from "vitest";

export interface FakeReply {
  status?: number;
  body: unknown;
}

// A fake fetch: each route is a URL prefix and the reply it should give
export function routedFetch(routes: Record<string, FakeReply>) {
  return vi.fn<typeof fetch>(async (input) => {
    const url = String(input);
    const prefix = Object.keys(routes).find((candidate) => url.startsWith(candidate));
    if (!prefix) throw new Error(`Unexpected request to ${url}`);

    const { status = 200, body } = routes[prefix]!;
    return new Response(JSON.stringify(body), { status });
  });
}

export function callTo(fetchMock: ReturnType<typeof routedFetch>, urlPrefix: string) {
  const call = fetchMock.mock.calls.find(([input]) => String(input).startsWith(urlPrefix));
  if (!call) throw new Error(`No request was sent to ${urlPrefix}`);

  const init = (call[1] ?? {}) as RequestInit;
  return {
    url: String(call[0]),
    headers: (init.headers ?? {}) as Record<string, string>,
    form: Object.fromEntries(new URLSearchParams(String(init.body ?? ""))),
  };
}