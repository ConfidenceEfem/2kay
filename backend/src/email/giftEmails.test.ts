import { describe, it, expect, vi } from "vitest";
import type { Db } from "../db/client.js";
import { createGiftNotifier } from "./giftEmails.js";
import type { Email } from "./mailer.js";

const baseGift = {
  amountKobo: 500_000,
  message: null as string | null,
  anonymous: false,
  senderName: "Tolu" as string | null,
  senderEmail: "tolu@example.com",
  recipient: { platform: "X", username: "ada", user: null as { email: string } | null },
};

function setup(gift: typeof baseGift | null, send = vi.fn(async (_email: Email) => {})) {
  const db = { gift: { findUnique: async () => gift } } as unknown as Db;
  const notify = createGiftNotifier({ db, mailer: { send }, frontendUrl: "https://2kay.example.com" });
  return { notify, send };
}

describe("gift emails", () => {
  it("sends only a receipt while the handle is unclaimed", async () => {
    const { notify, send } = setup(baseGift);
    await notify("g1");

    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![0].to).toBe("tolu@example.com");
    expect(send.mock.calls[0]![0].subject).toContain("₦5,000");
  });

  it("also tells the owner of a claimed handle, and hides an anonymous sender", async () => {
    const { notify, send } = setup({
      ...baseGift,
      anonymous: true,
      message: "Enjoy",
      recipient: { ...baseGift.recipient, user: { email: "ada@example.com" } },
    });
    await notify("g1");

    expect(send).toHaveBeenCalledTimes(2);
    const ownerMail = send.mock.calls.map((c) => c[0]).find((m) => m.to === "ada@example.com")!;
    expect(ownerMail.subject).toBe("Someone sent you ₦5,000 on 2kay");
    expect(ownerMail.html).not.toContain("Tolu");
  });

  it("escapes what the sender typed", async () => {
    const { notify, send } = setup({
      ...baseGift,
      senderName: "<b>Hacker</b>",
      message: '<script>alert("x")</script>',
      recipient: { ...baseGift.recipient, user: { email: "ada@example.com" } },
    });
    await notify("g1");

    const ownerMail = send.mock.calls.map((c) => c[0]).find((m) => m.to === "ada@example.com")!;
    expect(ownerMail.html).not.toContain("<script>");
    expect(ownerMail.html).not.toContain("<b>Hacker");
    expect(ownerMail.html).toContain("&lt;script&gt;");
  });

  it("never throws when the email service fails, and still sends the other email", async () => {
    const send = vi.fn(async (email: Email) => {
      if (email.to === "tolu@example.com") throw new Error("Brevo answered 500");
    });
    const { notify } = setup({ ...baseGift, recipient: { ...baseGift.recipient, user: { email: "ada@example.com" } } }, send);
    vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(notify("g1")).resolves.toBeUndefined();
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("does nothing for a gift that doesn't exist", async () => {
    const { notify, send } = setup(null);
    await notify("missing");
    expect(send).not.toHaveBeenCalled();
  });
});