import type { Db } from "../db/client.js";
import type { Mailer } from "./mailer.js";

const PLATFORM_NAMES: Record<string, string> = { TELEGRAM: "Telegram", X: "X", TIKTOK: "TikTok" };

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export const naira = (kobo: number) => `₦${(kobo / 100).toLocaleString("en-NG")}`;

export function layout(heading: string, paragraphs: string[], button: { label: string; url: string }): string {
  const body = paragraphs.map((p) => `<p style="margin:0 0 16px;font-size:16px;line-height:1.5">${p}</p>`).join("");
  return `<!doctype html><html><body style="margin:0;background:#f4fbf8;font-family:Arial,Helvetica,sans-serif;color:#0b3d33">
<div style="max-width:520px;margin:0 auto;padding:24px 16px">
<div style="background:#15cea5;border-radius:24px 24px 0 0;padding:20px 28px;font-size:22px;font-weight:bold">2kay</div>
<div style="background:#ffffff;border-radius:0 0 24px 24px;padding:28px">
<h1 style="margin:0 0 16px;font-size:22px">${heading}</h1>
${body}
<a href="${button.url}" style="display:inline-block;background:#15cea5;color:#0b3d33;text-decoration:none;font-weight:bold;padding:14px 28px;border-radius:999px">${button.label}</a>
</div></div></body></html>`;
}

export interface NotifierDeps {
  db: Db;
  mailer: Mailer;
  frontendUrl: string;
}

// Sent after a gift is paid. Never throws: a failed email must not affect the payment.
export function createGiftNotifier({ db, mailer, frontendUrl }: NotifierDeps) {
  return async function notifyGiftFunded(giftId: string): Promise<void> {
    const gift = await db.gift.findUnique({
      where: { id: giftId },
      select: {
        amountKobo: true,
        message: true,
        anonymous: true,
        senderName: true,
        senderEmail: true,
        recipient: { select: { platform: true, username: true, user: { select: { email: true } } } },
      },
    });
    if (!gift) return;

    const handle = `@${gift.recipient.username}`;
    const platform = PLATFORM_NAMES[gift.recipient.platform] ?? gift.recipient.platform;
    const amount = naira(gift.amountKobo);
    const sends: Promise<void>[] = [];

    sends.push(
      mailer.send({
        to: gift.senderEmail,
        subject: `Your ${amount} gift to ${handle} was paid`,
        text: `Your payment went through. ${handle} on ${platform} has ${amount} waiting on 2kay. Let them know so they can claim it: ${frontendUrl}/claim`,
        html: layout(
          "Your gift was paid",
          [
            `${escapeHtml(handle)} on ${platform} has <strong>${amount}</strong> waiting on 2kay.`,
            "Let them know, so they can log in with their account and claim it.",
          ],
          { label: "Share the claim link", url: `${frontendUrl}/claim` }
        ),
      })
    );

    const ownerEmail = gift.recipient.user?.email;
    if (ownerEmail) {
      const from = gift.anonymous ? "Someone" : (gift.senderName ?? "Someone");
      const note = gift.message ? ` They wrote: "${gift.message}"` : "";
      sends.push(
        mailer.send({
          to: ownerEmail,
          subject: `${from} sent you ${amount} on 2kay`,
          text: `${from} sent ${handle} ${amount}.${note} See it on your dashboard: ${frontendUrl}/dashboard`,
          html: layout(
            `${escapeHtml(from)} sent you ${amount}`,
            [
              `A gift for ${escapeHtml(handle)} just landed in your 2kay balance.`,
              ...(gift.message ? [`<em>"${escapeHtml(gift.message)}"</em>`] : []),
            ],
            { label: "See my balance", url: `${frontendUrl}/dashboard` }
          ),
        })
      );
    }

    const results = await Promise.allSettled(sends);
    for (const result of results) {
      if (result.status === "rejected") console.error(`[email] could not send: ${(result.reason as Error).message}`);
    }
  };
}