import { describe, it, expect, vi } from "vitest";
import { callTo, routedFetch } from "../test/fakeFetch.js";
import { createTiktokProvider } from "./tiktokProvider.js";

const REDIRECT = "https://api.example.com/identities/claim/callback/tiktok";
const options = { clientId: "tt_key", clientSecret: "tt_secret", redirectUri: REDIRECT };

const TOKEN = "https://open.tiktokapis.com/v2/oauth/token/";
const INFO = "https://open.tiktokapis.com/v2/user/info/";

const happyRoutes = {
  [TOKEN]: { body: { access_token: "access_1", open_id: "open_1" } },
  [INFO]: { body: { error: { code: "ok", message: "" }, data: { user: { open_id: "open_1", username: "ada.lovelace" } } } },
};

describe("TikTok claim provider", () => {
  it("does not use PKCE", () => {
    expect(createTiktokProvider(options).usesPkce).toBe(false);
  });

  it("builds the authorization URL", () => {
    const url = new URL(createTiktokProvider(options).buildAuthorizationUrl("state_1"));

    expect(url.origin + url.pathname).toBe("https://www.tiktok.com/v2/auth/authorize/");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_key: "tt_key",
      scope: "user.info.basic,user.info.profile",
      response_type: "code",
      redirect_uri: REDIRECT,
      state: "state_1",
    });
  });

  it("trades the code for the account", async () => {
    const fetchMock = routedFetch(happyRoutes);

    const account = await createTiktokProvider({ ...options, fetchImpl: fetchMock }).completeLogin("code_1");

    expect(account).toEqual({ username: "ada.lovelace", platformUserId: "open_1" });
    expect(callTo(fetchMock, TOKEN).form).toEqual({
      client_key: "tt_key",
      client_secret: "tt_secret",
      code: "code_1",
      grant_type: "authorization_code",
      redirect_uri: REDIRECT,
    });
    expect(callTo(fetchMock, INFO).headers.Authorization).toBe("Bearer access_1");
  });

  it("falls back to the id from the token when the profile leaves it out", async () => {
    const fetchMock = routedFetch({
      ...happyRoutes,
      [INFO]: { body: { error: { code: "ok" }, data: { user: { username: "ada.lovelace" } } } },
    });

    const account = await createTiktokProvider({ ...options, fetchImpl: fetchMock }).completeLogin("code_1");

    expect(account.platformUserId).toBe("open_1");
  });

  it("reports an account with no public username as its own problem", async () => {
    for (const user of [{ open_id: "open_1" }, { open_id: "open_1", username: "" }]) {
      const fetchMock = routedFetch({ ...happyRoutes, [INFO]: { body: { error: { code: "ok" }, data: { user } } } });

      await expect(createTiktokProvider({ ...options, fetchImpl: fetchMock }).completeLogin("code_1")).rejects.toMatchObject({
        code: "NO_USERNAME",
      });
    }
  });

  it("fails cleanly when TikTok refuses the code", async () => {
    const fetchMock = routedFetch({ ...happyRoutes, [TOKEN]: { status: 400, body: { error: "invalid_grant", error_description: "Code expired" } } });

    const error = await createTiktokProvider({ ...options, fetchImpl: fetchMock }).completeLogin("bad").catch((e) => e);

    expect(error).toMatchObject({ code: "EXCHANGE_FAILED" });
    expect(error.message).toBe("EXCHANGE_FAILED");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("fails cleanly when TikTok answers 200 with an error body", async () => {
    const fetchMock = routedFetch({ ...happyRoutes, [TOKEN]: { body: { error: "access_denied" } } });

    await expect(createTiktokProvider({ ...options, fetchImpl: fetchMock }).completeLogin("code_1")).rejects.toMatchObject({
      code: "EXCHANGE_FAILED",
    });
  });

  it("fails cleanly when the profile lookup reports an error", async () => {
    const fetchMock = routedFetch({ ...happyRoutes, [INFO]: { body: { error: { code: "scope_not_authorized", message: "No scope" } } } });

    await expect(createTiktokProvider({ ...options, fetchImpl: fetchMock }).completeLogin("code_1")).rejects.toMatchObject({
      code: "EXCHANGE_FAILED",
    });
  });

  it("fails cleanly when TikTok cannot be reached", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => {
      throw new TypeError("network down");
    });

    await expect(createTiktokProvider({ ...options, fetchImpl: fetchMock }).completeLogin("code_1")).rejects.toMatchObject({
      code: "EXCHANGE_FAILED",
    });
  });
});