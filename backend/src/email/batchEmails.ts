import type { Db } from "../db/client.js";
import { escapeHtml, layout, naira } from "./giftEmails.js";
import type { NotifierDeps } from "./giftEmails.js";

// Sent after a bulk payment is confirmed. Never throws: a failed email must not affect the payment.
export function createBatchNotifier({ db, mailer, frontendUrl }: NotifierDeps) {
  return async function notifyBatchFunded(batchId: string): Promise<void> {
    const batch = await db.giftBatch.findUnique({
      where: { id: batchId },
      select: {
        totalKobo: true,
        senderEmail: true,
        gifts: {
          orderBy: { createdAt: "asc" },
          select: {
            amountKobo: true,
            message: true,
            anonymous: true,
            senderName: true,
            recipient: { select: { username: true, user: { select: { email: true } } } },
          },
        },
      },
    });
    if (!batch) return;

    const total = naira(batch.totalKobo);
    const count = batch.gifts.length;
    const lines = batch.gifts.map((g) => `@${g.recipient.username}: ${naira(g.amountKobo)}`);
    const sends: Promise<void>[] = [];

    // One receipt for the whole payment, not one per person
    sends.push(
      mailer.send({
        to: batch.senderEmail,
        subject: `Your ${total} gift to ${count} ${count === 1 ? "person" : "people"} was paid`,
        text: `Your payment went through.\n${lines.join("\n")}\nLet them know so they can claim it: ${frontendUrl}/claim`,
        html: layout(
          "Your gifts were paid",
          [`<strong>${total}</strong> went to:`, lines.map((line) => escapeHtml(line)).join("<br>"), "Let them know, so they can log in with their account and claim it."],
          { label: "Share the claim link", url: `${frontendUrl}/claim` }
        ),
      })
    );

    for (const gift of batch.gifts) {
      const ownerEmail = gift.recipient.user?.email;
      if (!ownerEmail) continue;

      const handle = `@${gift.recipient.username}`;
      const from = gift.anonymous ? "Someone" : (gift.senderName ?? "Someone");
      const amount = naira(gift.amountKobo);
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