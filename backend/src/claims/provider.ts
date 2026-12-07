export type ClaimPlatform = "TELEGRAM" | "X" | "TIKTOK";

export interface ClaimedAccount {
  username: string; // as the platform spells it
  platformUserId: string; // the platform's permanent id: usernames can change hands, ids cannot
}

// One of these per platform. The claim routes only talk to this shape.
export interface ClaimProvider {
  platform: ClaimPlatform;
  usesPkce: boolean;
  buildAuthorizationUrl(state: string, codeChallenge?: string): string;
  completeLogin(code: string, codeVerifier?: string): Promise<ClaimedAccount>;
}

export interface ProviderOptions {
  clientId: string; // X client id, TikTok client key, Telegram bot id
  clientSecret: string;
  redirectUri: string;
  fetchImpl?: typeof fetch; // tests pass a fake here
}

export type ClaimProviderErrorCode = "EXCHANGE_FAILED" | "NO_USERNAME";

// The message is only the code. The platform's own wording goes in `detail`, for our logs only.
export class ClaimProviderError extends Error {
  constructor(
    public readonly code: ClaimProviderErrorCode,
    public readonly detail: string = ""
  ) {
    super(code);
    this.name = "ClaimProviderError";
  }
}

export interface PlatformReply {
  ok: boolean;
  status: number;
  data: Record<string, unknown>;
}

// Calls a platform and always returns a plain object, whatever came back
export async function callPlatform(fetchImpl: typeof fetch, url: string, init: RequestInit): Promise<PlatformReply> {
  let response: Response;
  try {
    response = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new ClaimProviderError("EXCHANGE_FAILED", "could not reach the platform");
  }

  const parsed: unknown = await response.json().catch(() => null);
  const data = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};

  return { ok: response.ok, status: response.status, data };
}