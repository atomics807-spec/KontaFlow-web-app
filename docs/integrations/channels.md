# Integrations

Each provider is isolated behind an adapter under `src/lib/integrations` or a
route handler, so a provider can be replaced without touching bookkeeping code.
Secrets are read through `getServerEnv()` and never reach the client bundle.

## Africa's Talking — USSD

Endpoint: `POST /api/ussd` (`application/x-www-form-urlencoded`).

See [USSD integration](./ussd.md) for the full provider setup, menu map,
verification flow and production checklist.

Summary:

* Required fields: `sessionId`, `phoneNumber`, `serviceCode`, `text`.
* `USSD_CALLBACK_TOKEN` is required and must match `?token=` or
  `x-ussd-token` using a constant-time compare.
* A number must be linked in Settings and verified by entering a six-digit code
  from the handset. Browser possession of the code is not proof of control.
* `public.ussd_sessions` enforces a sliding timeout (default 180 seconds),
  path continuity, wrong-phone/workspace checks and cached terminal responses.
* Entries go through `public.record_channel_transaction` with
  `channel = 'ussd'`; `client_generated_id` is derived from the session and
  cumulative path so provider retries are idempotent.
* Role, account restriction and subscription checks run on every verified
  callback. `past_due` is read-only.
* Responses are plain text with `CON ` or `END ` prefixes and are clamped to
  182 characters.
* `AFRICASTALKING_API_KEY` is reserved for outbound SMS; the USSD callback uses
  the service-role Supabase client.

## WhatsApp (Twilio)

Endpoint: `POST /api/whatsapp` (`application/x-www-form-urlencoded`). Twilio
signs every request with `X-Twilio-Signature`; the route validates the
signature against `TWILIO_AUTH_TOKEN` over the canonical public URL
(`NEXT_PUBLIC_APP_URL` + `/api/whatsapp`) and the sorted form fields. Missing or invalid signatures return 403. There is no GET
challenge or Meta handshake.

### Linking a number

A number is only trusted after the person proves control of it from WhatsApp.
Browser possession of a code is not proof.

1. An owner/admin opens **Settings → Connected channels**, selects WhatsApp and
   enters the number. `requestWhatsappLink()` normalises it to E.164 and stores
   an HMAC of a six-digit code (`verification_code_hash`), a 10-minute expiry
   and a 0/5 attempt counter. The plaintext code is returned to the browser
   once and never stored.
2. The user sends `VERIFY 123456` from that WhatsApp number. The webhook
   validates the Twilio signature, resolves the pending row, checks
   expiry/attempts, and marks it verified with `consent_at` and
   `consent_version`.
3. If the number is already verified or belongs to another workspace, the
   request is rejected. Unlink removes the row; the unique `(channel, address)`
   constraint prevents duplicates.

Authenticated clients do not insert `channel_identities` directly: the
migration revokes insert/update/delete and the link workflow runs on the
service role after an active-membership and restriction check.

### Message pipeline

1. Parse Twilio's form fields: `MessageSid`/`SmsMessageSid`, `From`, `To`,
   `Body`, `ProfileName`, `NumMedia` and `WaId`.
2. Validate the Twilio signature, then claim each `message:<MessageSid>` once
   with `claim_webhook_event`. Duplicates and concurrent deliveries are
   skipped. A two-minute lease allows crash recovery.
3. Resolve the sender through `channel_identities`. Pending rows may only
   complete the `VERIFY` challenge; commands require a verified row. In both
   cases re-check that the linked member is active, unrestricted, and still has
   the required role.
4. Open/refresh the 24-hour customer-service window from the inbound timestamp.
5. Route the text deterministically, or fall back to the assistant with the
   same audited tools as the web app (`serviceRole: true`).
6. Log inbound/outbound messages, update delivery statuses, and return 200 so
   Twilio stops retrying. Genuine processing failures return 500.

Twilio status callbacks use the same endpoint with `MessageStatus` instead of
`Body`. `queued`, `sent`, `delivered`, `read`, `failed` and `undelivered` are
recorded; `undelivered` is stored as `failed` with the provider error code.
Outbound messages set `StatusCallback` to `<NEXT_PUBLIC_APP_URL>/api/whatsapp`.

### Commands

| Message | Action |
| --- | --- |
| `I spent 500 on transport.` | Assistant records an expense draft/entry with the same validation as the web app |
| `Show my sales today.` | Income, expenses, net and cash for today in the workspace timezone |
| `Generate my weekly report.` | Rolling seven-day report with top expense category |
| `How much do customers owe me?` | Open/part-paid receivable total and overdue amount |
| `Cash on hand` | Current cash balance |
| `HELP` / `AIDE` / `MENU` | Command list |
| `STOP` / `START` | Consent opt-out / opt-in |
| Anything else | Assistant fallback (reads and records through audited tools) |

French and Pidgin phrasing for the same intents is handled by the deterministic
router; unknown wording goes to the assistant. Replies are in the workspace or
profile locale.

### Windows, consent and provider limits

* Free-form replies are only sent inside the 24-hour window. Outside it the
  adapter refuses (`outside_window`). The scheduled report uses
  `TWILIO_REPORT_CONTENT_SID` when configured; otherwise it is skipped. The
  link code uses `TWILIO_VERIFICATION_CONTENT_SID` when configured.
* `STOP` sets `opted_out_at`; all non-consent messages then receive the opt-out
  reply until `START`.
* Delivery statuses (`queued`, `sent`, `delivered`, `read`, `failed`) are
  recorded without regressing to an earlier state. Provider error code/title
  are stored for support.
* Message ids and tool writes are idempotent. The assistant derives a stable
  per-message, per-tool-call key from `wa:<message-id>` and hashes it into
  `client_generated_id`, so a Twilio retry cannot create a second transaction
  while two entries in one message stay distinct.

### Configuration

Create a Twilio WhatsApp sender, then set its inbound webhook and status
callback to `https://<your-domain>/api/whatsapp`, and set:

* `TWILIO_ACCOUNT_SID` — Twilio account SID.
* `TWILIO_AUTH_TOKEN` — signs and validates every webhook; required.
* `TWILIO_WHATSAPP_NUMBER` — Twilio WhatsApp sender in E.164 form, for example
  `+14155238886`. The adapter adds the `whatsapp:` prefix.
* `TWILIO_REPORT_CONTENT_SID` — optional approved Content template for reports,
  with five positional variables (workspace, period, income, expenses, net).
* `TWILIO_VERIFICATION_CONTENT_SID` — optional approved Content template for the
  link code, with one positional variable (code).
* `RATE_LIMIT_WHATSAPP_PER_MINUTE` — per-sender inbound limit.

## OpenAI — assistant

* Server-side only (`src/lib/ai/client.ts`); the browser talks to
  `/api/ai/chat` (session-authenticated, rate-limited per user).
* Tool calling is allow-listed:
  * `get_overview` — period totals, cash, top categories
  * `list_transactions` — recent entries filtered by kind/period
  * `record_transaction` — validates category/account/amount, then calls
    `record_transaction` with `channel = 'ai'`
  * `list_contacts` — customers and suppliers
* Multiple tool calls per turn are bounded; output is capped by
  `AI_MAX_OUTPUT_TOKENS`.
* Monthly quota comes from the workspace plan (`npm`-visible in the billing
  page); consumed through `consume_quota` (session) or
  `consume_channel_quota` (webhook).
* Without `OPENAI_API_KEY` the assistant UI shows a "not configured" state
  instead of failing.

## Resend — email

`sendEmail()` returns `{ sent: false, reason }` rather than throwing, so a
missing key never blocks a business action. Used for workspace invitations
(seven-day link) and the daily close digest.

## Payments

`PAYMENT_PROVIDER` selects the intended adapter (`none`, `mtn-momo`,
`orange-money`, `aggregator`, `demo`) and the schema stores subscriptions,
payment transactions and usage. Billing pages show the plan catalogue, current
plan, usage and payment history. Real checkout requires matching provider
credentials and `PAYMENT_MODE=sandbox|production`; `PAYMENT_PROVIDER=demo` is a
sandbox-only preview adapter that approves immediately and moves no money.
Provider adapters implement checkout and status verification behind the same
interface; callback signatures are verified like the WhatsApp adapter.

## Offline sync

`src/lib/offline/outbox.ts` queues entries in IndexedDB when the browser is
offline and `POST /api/sync` flushes them. The server verifies the session,
scopes every row to the caller's workspace, and relies on
`client_generated_id` for idempotency. `sync_received_at` records when the
server accepted the batch, while `occurred_on` keeps the original business date.
