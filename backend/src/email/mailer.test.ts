import { describe, it, expect, vi } from "vitest";
import { createBrevoMailer } from "./mailer.js";

const email = { to: "ada@example.com", subject: "Hi", html: "<p>Hi</p>", text: "Hi" };

describe("Brevo mailer", () => {
  it("sends the email to Brevo with the key in a header", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 201 }));
    const mailer = createBrevoMailer({ apiKey: "key_123", fromEmail: "hello@2kay.app", fromName: "2kay", fetchImpl });

    await mailer.send(email);

    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.brevo.com/v3/smtp/email");
    expect((init.headers as Record<string, string>)["api-key"]).toBe("key_123");
    const body = JSON.parse(init.body as string);
    expect(body.sender).toEqual({ name: "2kay", email: "hello@2kay.app" });
    expect(body.to).toEqual([{ email: "ada@example.com" }]);
    expect(body.subject).toBe("Hi");
  });

   it("fails with the status and Brevo's reason, but never the key", async () => {
    const fetchImpl = vi.fn(async () => new Response('{"code":"invalid_parameter","message":"Sender not valid"}', { status: 400 }));
    const mailer = createBrevoMailer({ apiKey: "key_123", fromEmail: "hello@2kay.app", fromName: "2kay", fetchImpl });

    await expect(mailer.send(email)).rejects.toThrow("Brevo answered 400: Sender not valid");
    await mailer.send(email).catch((error: Error) => {
      expect(error.message).not.toContain("key_123");
    });
  });

  it("still fails clearly when Brevo's reply is not JSON", async () => {
    const fetchImpl = vi.fn(async () => new Response("Bad gateway", { status: 502 }));
    const mailer = createBrevoMailer({ apiKey: "key_123", fromEmail: "hello@2kay.app", fromName: "2kay", fetchImpl });

    await expect(mailer.send(email)).rejects.toThrow("Brevo answered 502");
  });
});