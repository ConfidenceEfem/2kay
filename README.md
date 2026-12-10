# 2kay

**Gift anyone online. Pay in your currency. They get naira.**

2kay lets you send money to a person's **Telegram, X or TikTok handle**, even if they have never heard of 2kay. The sender pays through Kora Checkout in their own currency. The gift waits on the handle as a naira balance until the real owner proves the handle is theirs by logging in with that platform. After a one-time identity check, the owner cashes out to a Nigerian bank account, or to mobile money in Ghana or Kenya.

- **Live app:** https://twokay-rrdm.onrender.com
- **API:** https://twokay-api.onrender.com (`/health` to wake it; the free plan sleeps)
- Built for the Kora hackathon, on Kora's sandbox.

1 token = ₦100. A gift is a whole number of tokens, from 1 to 500.

---

## How a gift travels

```mermaid
flowchart LR
  A[Sender picks a handle and tokens] --> B[Kora Checkout<br/>pays in own currency]
  B --> C{Kora webhook<br/>signature checked}
  C -->|verified with Kora again| D[Gift credited to the handle's<br/>naira ledger balance]
  D --> E[Owner logs in with<br/>Telegram, X or TikTok]
  E --> F[BVN identity check + PIN]
  F --> G[Withdraw to a bank in their name<br/>or GHS / KES mobile money]
```

1. **Send.** Choose a platform, a handle and a number of tokens. No account is needed to send one gift.
2. **Pay.** Kora Checkout takes the payment. 2kay never sees card details.
3. **Credit.** When Kora confirms, 2kay asks Kora again to verify the charge, then credits the handle's balance exactly once.
4. **Claim.** The owner logs in with the platform itself, so only the real owner can claim.
5. **Verify.** The owner confirms their BVN once and sets a 4-digit withdrawal PIN.
6. **Cash out.** Bank withdrawals go only to an account whose name matches the verified name. GHS and KES mobile money is converted at a live Kora rate, shown with a countdown before the owner confirms.

---

## Features

| Feature | What it does |
|---|---|
| **Gifts to a handle** | Telegram, X or TikTok. Optional message, optional anonymity. |
| **Bulk gifts** | One Kora payment funds gifts to up to 25 handles, credited together. Paste a list or add rows. |
| **Share links and QR codes** | `/to/x/handle` opens the send page with the handle filled in. A full-screen QR is made for live streams and events. |
| **Fundraisers** | A campaign page (for example "My school fees") with a story, a goal bar and a QR. Gifts land on the owner's handle. |
| **Claiming** | Log in with the platform: X (OAuth with PKCE), TikTok (OAuth) or Telegram login. |
| **BVN verification** | One-time check through Kora. Only the verified name is stored, never the BVN. |
| **Withdrawals** | Nigerian banks in naira. Ghana (MTN) and Kenya (M-Pesa) mobile money through Kora conversion. |
| **Withdrawal PIN** | 4 digits, hashed, set with the account password, locks for 15 minutes after 5 wrong tries. |
| **Email** | Receipts to the sender and a notice to the owner, through Brevo. |
| **History** | Gifts sent and gifts received. |
| **Mobile first** | Every page is built to work at phone width. |

## Kora APIs used

| Kora product | Used for |
|---|---|
| **Checkout** (initialize and verify charge) | Taking the gift payment; confirming it server to server |
| **Webhooks** | `charge.success`, `charge.failed` and payout events, with signature verification |
| **Identity verification** | BVN check before the first withdrawal |
| **Banks and account resolution** | Bank list; confirming the account name matches the verified name |
| **Payouts** | Bank transfers and mobile money payouts |
| **Exchange rates and conversion** | The live GHS and KES amount shown before a mobile money withdrawal |
| **Dynamic currency conversion** | Paying a naira gift in USD, GBP, EUR, GHS or KES (built; see Known limits) |

---

## How the money is kept safe

Money is the part that must not be wrong, so it is built defensively.

- **The ledger is append-only and idempotent.** Balances come from ledger entries with unique idempotency keys. Confirming the same payment twice, or at the same moment, credits once.
- **Never trust the webhook alone.** Every webhook is signature-checked, then 2kay asks Kora to verify the charge and compares the amount before crediting. A wrong amount credits nothing and is flagged for review.
- **Bulk payments are all or nothing.** One payment, one confirmation, every recipient credited in a single database transaction.
- **No refund on uncertain payouts.** If a payout's outcome is unclear it is held for review instead of being refunded or repaid. A background reconciler asks Kora about every open withdrawal, so a lost webhook never leaves money stuck.
- **Names must match.** A bank account is resolved first, and the withdrawal is refused unless the account name matches the BVN-verified name.
- **A PIN gates every withdrawal.** It is checked before any money or Kora call. Wrong tries are counted in the database, so parallel guesses cannot dodge the lockout.
- **Foreign withdrawals are capped** at 50 tokens (₦5,000) each, because mobile money accounts cannot be name-checked. The quote is a signed, one-use token.
- **Rate limits** on logins, signups, BVN checks, withdrawals, gifts and claims. The BVN check is limited hardest because each one costs money.
- **Secrets stay out of logs.** Config errors list names, never values. Errors from Kora and Brevo log a status and a short reason only.

---

## Tech stack

**Backend:** Node.js, TypeScript (strict, ESM), Express 5, Zod, Prisma 7 on PostgreSQL (Neon), bcryptjs, JSON Web Tokens, express-rate-limit. Tested with Vitest and Supertest.
**Frontend:** React 19, Vite, Tailwind CSS v4, React Router, lucide-react, qrcode.react.
**Services:** Kora (payments, identity, payouts), Brevo (email), Render (hosting), Neon (database).

## Project layout

```
backend/
  prisma/            schema and migrations
  src/
    auth/            register, login, tokens
    gifts/           single and bulk gifts, history
    ledger/          the append-only ledger
    campaigns/       fundraisers
    claims/          X, TikTok and Telegram handle claims
    kyc/             BVN verification
    withdrawals/     bank and mobile money payouts, quotes, reconciler
    pin/             withdrawal PIN
    kora/            the Kora client and each Kora call
    webhooks/        signature-checked Kora webhooks
    email/           Brevo mailer and notifications
    http/            rate limits, errors
    scripts/         kora:check, kora:bvn, email:test
frontend/
  src/
    pages/           one file per screen
    components/      layout, ticket, buttons, fields
    lib/             API client and money helpers
```

---

## Run it locally

You need Node 20 or newer, a PostgreSQL database (a free Neon project works), and a Kora sandbox account.

### 1. Backend

```bash
cd backend
npm install
cp .env.example .env     # then fill in the values below
npm run db:migrate       # creates the tables
npm run dev              # http://localhost:4000
```

| Variable | Needed | What it is |
|---|---|---|
| `DATABASE_URL` | yes | PostgreSQL connection string |
| `JWT_SECRET` | yes | At least 32 random characters |
| `KORA_SECRET_KEY` | yes | Kora secret key (sandbox `sk_test_...`) |
| `KORA_PUBLIC_KEY` | yes, for the bank list | Kora public key |
| `KORA_BASE_URL` | no | Defaults to `https://api.korapay.com` |
| `FRONTEND_URL` | yes in production | Where the app is hosted, no trailing slash. Controls CORS and every redirect |
| `BACKEND_URL` | yes in production | Public address of this API. Used for the Kora webhook and OAuth callbacks |
| `TEST_DATABASE_URL` | for tests | A separate database. Tests wipe it |
| `X_CLIENT_ID`, `X_CLIENT_SECRET` | for X login | Set together |
| `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET` | for TikTok login | Set together |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_ID`, `TELEGRAM_BOT_SECRET` | for Telegram login | Your bot's credentials |
| `BREVO_API_KEY`, `EMAIL_FROM`, `EMAIL_FROM_NAME` | for email | Key and a verified sender, set together. The name defaults to `2kay` |

Set the OAuth redirect addresses on each platform to `BACKEND_URL/identities/claim/callback/x`, `.../tiktok` and `.../telegram`. Set Kora's webhook address to `BACKEND_URL/webhooks/kora`.

If Brevo's **Authorised IPs** blocking is on, switch it off, because a hosted server's address changes.

### 2. Frontend

```bash
cd frontend
npm install
echo "VITE_API_URL=http://localhost:4000" > .env
npm run dev              # http://localhost:5173
```

| Variable | What it is |
|---|---|
| `VITE_API_URL` | Address of the backend |
| `VITE_FOREIGN_PAYMENTS` | Set to `on` to offer USD, GBP, EUR, GHS and KES at checkout. Leave it off until Kora enables currency conversion on the account |

### 3. Useful checks

```bash
npm run typecheck        # backend type check
npm test                 # 550+ tests (needs TEST_DATABASE_URL for the database ones)
npm run kora:check       # confirms the Kora keys work
npm run email:test -- you@example.com   # confirms Brevo can send
```

### Deploying

Deploy the backend as a Node web service (`npm run build`, then `npm start`) and the frontend as a static site (`npm run build`, publish `dist`). The frontend is a single-page app, so add a rewrite rule from `/*` to `/index.html`, or refreshing a page or opening a shared link shows "Not Found".

---

## API overview

| Area | Endpoints |
|---|---|
| Auth | `POST /auth/register`, `POST /auth/login`, `GET /auth/me` |
| Gifts | `POST /gifts`, `GET /gifts/:reference`, `POST /gifts/bulk`, `GET /gifts/bulk/:reference`, `GET /gifts/sent`, `GET /gifts/received` |
| Handles | `GET /identities`, `POST /identities/claim/start`, platform callbacks under `/identities/claim/callback/` |
| Fundraisers | `POST /campaigns`, `GET /campaigns/mine`, `GET /campaigns/:slug` (public), `POST /campaigns/:id/close` |
| Identity | `/kyc` (BVN check and status) |
| PIN | `GET /pin`, `POST /pin` |
| Withdrawals | `GET /banks`, `GET /withdrawals/options`, `POST /withdrawals/quote`, `POST /withdrawals`, `GET /withdrawals` |
| Webhooks | `POST /webhooks/kora` (signature-checked) |

Every error has the same shape: `{ "error": { "code", "message", "issues?" } }`.

---

## Known limits

- **Paying in a foreign currency needs Kora to enable currency conversion on the merchant account.** It is built (checkout, verification and the rate bookkeeping are tested), but it is blocked on a Kora sandbox account, so the live app offers naira at checkout. Setting `VITE_FOREIGN_PAYMENTS=on` turns the other currencies on once Kora enables it. Cross-currency is shown on the other side instead: withdrawing to GHS and KES mobile money uses live Kora conversion.
- **Sandbox only.** Payments, identity checks and payouts run against Kora's sandbox, so identity checks use Kora's test data (for example the sandbox test BVN `22222222222`).
- **Bulk gifts need an account.** A single gift does not, so every bulk gift has a known sender.
- **Mobile money is capped** at 50 tokens per withdrawal, since account names can't be checked.
- **Email to the owner needs a claim first.** A handle has no email until its owner claims it, so before that only the sender gets a receipt.
- The free hosting plan sleeps; the first request after idle can take up to a minute.
