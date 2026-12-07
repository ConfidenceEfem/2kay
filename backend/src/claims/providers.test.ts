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

    expect(Object.keys(onlyX)).toEqual(["X"]);
    expect(Object.keys(onlyTiktok)).toEqual(["TIKTOK"]);
  });

  it("sends people back to the address derived from the backend URL", () => {
    const { X, TIKTOK } = createClaimProviders({
      BACKEND_URL,
      X_CLIENT_ID: "id",
      X_CLIENT_SECRET: "secret",
      TIKTOK_CLIENT_KEY: "key",
      TIKTOK_CLIENT_SECRET: "secret",
    });

    const xRedirect = new URL(X!.buildAuthorizationUrl("s", "c")).searchParams.get("redirect_uri");
    const tiktokRedirect = new URL(TIKTOK!.buildAuthorizationUrl("s")).searchParams.get("redirect_uri");

    expect(xRedirect).toBe("https://api.example.com/identities/claim/callback/x");
    expect(tiktokRedirect).toBe("https://api.example.com/identities/claim/callback/tiktok");
  });
});