import { describe, it, expect } from "vitest";
import { claimRedirectUri, createClaimProviders } from "./providers.js";

const BACKEND_URL = "https://api.example.com";

describe("claimRedirectUri", () => {
  it("builds the address for each platform", () => {
    expect(claimRedirectUri(BACKEND_URL, "X")).toBe("https://api.example.com/identities/claim/callback/x");
    expect(claimRedirectUri(BACKEND_URL, "TIKTOK")).toBe("https://api.example.com/identities/claim/callback/tiktok");
    expect(claimRedirectUri(BACKEND_URL, "TELEGRAM")).toBe("https://api.example.com/identities/claim/callback/telegram");
  });

  it("copes with a trailing slash", () => {
    expect(claimRedirectUri("https://api.example.com/", "X")).toBe("https://api.example.com/identities/claim/callback/x");
  });
});

describe("createClaimProviders", () => {
  it("switches on nothing when no credentials are set", () => {
    expect(createClaimProviders({ BACKEND_URL })).toEqual({});
  });

  it("switches on only the platforms that have credentials", () => {
    const onlyX = createClaimProviders({ BACKEND_URL, X_CLIENT_ID: "id", X_CLIENT_SECRET: "secret" });
    const onlyTiktok = createClaimProviders({ BACKEND_URL, TIKTOK_CLIENT_KEY: "key", TIKTOK_CLIENT_SECRET: "secret" });
    const onlyTelegram = createClaimProviders({ BACKEND_URL, TELEGRAM_BOT_ID: "123", TELEGRAM_BOT_SECRET: "secret" });

    expect(Object.keys(onlyX)).toEqual(["X"]);
    expect(Object.keys(onlyTiktok)).toEqual(["TIKTOK"]);
    expect(Object.keys(onlyTelegram)).toEqual(["TELEGRAM"]);
  });

  it("switches on all three together", () => {
    const providers = createClaimProviders({
      BACKEND_URL,
      X_CLIENT_ID: "id",
      X_CLIENT_SECRET: "secret",
      TIKTOK_CLIENT_KEY: "key",
      TIKTOK_CLIENT_SECRET: "secret",
      TELEGRAM_BOT_ID: "123",
      TELEGRAM_BOT_SECRET: "secret",
    });

    expect(Object.keys(providers).sort()).toEqual(["TELEGRAM", "TIKTOK", "X"]);
  });

  it("sends people back to the address derived from the backend URL", () => {
    const { X, TIKTOK, TELEGRAM } = createClaimProviders({
      BACKEND_URL,
      X_CLIENT_ID: "id",
      X_CLIENT_SECRET: "secret",
      TIKTOK_CLIENT_KEY: "key",
      TIKTOK_CLIENT_SECRET: "secret",
      TELEGRAM_BOT_ID: "123",
      TELEGRAM_BOT_SECRET: "secret",
    });

    const redirectOf = (url: string) => new URL(url).searchParams.get("redirect_uri");

    expect(redirectOf(X!.buildAuthorizationUrl("s", "c"))).toBe("https://api.example.com/identities/claim/callback/x");
    expect(redirectOf(TIKTOK!.buildAuthorizationUrl("s"))).toBe("https://api.example.com/identities/claim/callback/tiktok");
    expect(redirectOf(TELEGRAM!.buildAuthorizationUrl("s", "c"))).toBe("https://api.example.com/identities/claim/callback/telegram");
  });
});