// Throwaway diagnostic: which key and URL shape does Kora accept for the bank list?
const base = (process.env.KORA_BASE_URL ?? "").replace(/\/+$/, "");
const keys: Record<string, string | undefined> = {
  secret: process.env.KORA_SECRET_KEY,
  public: process.env.KORA_PUBLIC_KEY,
};

const paths = ["/merchant/api/v1/misc/banks?countryCode=NG", "/merchant/api/v1/misc/banks"];

console.log("base URL host:", new URL(base).host, "| path prefix:", new URL(base).pathname);

for (const [keyName, key] of Object.entries(keys)) {
  if (!key) {
    console.log(`${keyName}: not set, skipped`);
    continue;
  }
  for (const path of paths) {
    const response = await fetch(`${base}${path}`, { headers: { Authorization: `Bearer ${key}` } });
    const body = (await response.json().catch(() => null)) as { message?: string; data?: unknown } | null;
    const count = Array.isArray(body?.data) ? body.data.length : "-";
    console.log(`${keyName} key | ${path} -> HTTP ${response.status} | "${body?.message}" | banks: ${count}`);
  }
}