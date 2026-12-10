export interface Email {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface Mailer {
  send(email: Email): Promise<void>;
}

export interface BrevoOptions {
  apiKey: string;
  fromEmail: string; // must be a verified sender in Brevo
  fromName: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

const BREVO_URL = "https://api.brevo.com/v3/smtp/email";

// Brevo explains what is wrong in a short "message" field, for example "Sender not valid".
// It never contains our key, so it is safe to show in the logs.
async function brevoReason(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { message?: unknown };
    return typeof body.message === "string" ? body.message.slice(0, 200) : "";
  } catch {
    return "";
  }
}

export function createBrevoMailer({ apiKey, fromEmail, fromName, fetchImpl = fetch, timeoutMs = 10_000 }: BrevoOptions): Mailer {
  return {
    async send(email) {
      const response = await fetchImpl(BREVO_URL, {
        method: "POST",
        headers: { "api-key": apiKey, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          sender: { name: fromName, email: fromEmail },
          to: [{ email: email.to }],
          subject: email.subject,
          htmlContent: email.html,
          textContent: email.text,
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (!response.ok) {
        const reason = await brevoReason(response);
        throw new Error(`Brevo answered ${response.status}${reason ? `: ${reason}` : ""}`);
      }
    },
  };
}