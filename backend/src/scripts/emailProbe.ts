import { readFileSync } from "node:fs";

// Reads backend/.env without printing anything secret
function loadDotEnv(): void {
  try {
    for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (!match || process.env[match[1]!] !== undefined) continue;
      process.env[match[1]!] = match[2]!.replace(/^(['"])(.*)\1$/, "$2");
    }
  } catch {
    // no .env file: use the real environment
  }
}

loadDotEnv();

const key = process.env.BREVO_API_KEY;
const from = process.env.EMAIL_FROM;
const fromName = process.env.EMAIL_FROM_NAME ?? "2kay";
const to = process.argv[2] ?? from;

async function brevo(path: string, init: RequestInit = {}) {
  const response = await fetch(`https://api.brevo.com/v3${path}`, {
    ...init,
    headers: { "api-key": key!, accept: "application/json", "content-type": "application/json" },
    signal: AbortSignal.timeout(15_000),
  });
  const text = await response.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    // not JSON
  }
  return { status: response.status, text: text.slice(0, 500), json };
}

async function main() {
  console.log("BREVO_API_KEY:", key ? `set (${key.length} characters)` : "NOT SET");
  console.log("EMAIL_FROM:", from ?? "NOT SET");
  console.log("EMAIL_FROM_NAME:", fromName);
  if (!key || !from) {
    console.log("\nFix: set BREVO_API_KEY and EMAIL_FROM in backend/.env (and in Render's Environment).");
    return;
  }

  const account = await brevo("/account");
  console.log("\n1. Is the key accepted?", account.status === 200 ? "yes" : `NO (status ${account.status}): ${account.text}`);
  if (account.status !== 200) {
    console.log("Fix: create a new API key in Brevo (SMTP & API > API Keys) and use the v3 key that starts with xkeysib-.");
    return;
  }

  const senders = await brevo("/senders");
  const list = ((senders.json as { senders?: { email: string; active: boolean }[] } | null)?.senders ?? []);
  const mine = list.find((s) => s.email.toLowerCase() === from.toLowerCase());
  console.log("\n2. Senders in your Brevo account:");
  for (const s of list) console.log(`   ${s.email}  ${s.active ? "verified" : "NOT verified"}`);
  if (!mine) console.log(`   EMAIL_FROM (${from}) is not in this list. Add it under Senders, Domains & Dedicated IPs > Senders, or change EMAIL_FROM to one that is listed.`);
  else if (!mine.active) console.log(`   ${from} is listed but not verified yet. Open the email Brevo sent to it and click the verify link.`);

  console.log(`\n3. Sending a test email to ${to}...`);
  const sent = await brevo("/smtp/email", {
    method: "POST",
    body: JSON.stringify({
      sender: { name: fromName, email: from },
      to: [{ email: to }],
      subject: "2kay test email",
      htmlContent: "<p>If you can read this, 2kay can send email.</p>",
      textContent: "If you can read this, 2kay can send email.",
    }),
  });
  console.log(sent.status === 201 ? "   Brevo accepted it. Check the inbox and the spam folder." : `   FAILED (status ${sent.status}): ${sent.text}`);
}

main().catch((error: Error) => console.error("Could not reach Brevo:", error.message));