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

      // Only the status goes into the error, so the key and the reply body can't leak into logs
      if (!response.ok) throw new Error(`Brevo answered ${response.status}`);
    },
  };
}