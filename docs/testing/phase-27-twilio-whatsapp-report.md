# Phase 27 — Twilio WhatsApp provider migration

Date: 2026-11-26
Status: implemented and verified locally (unit, build, channel E2E)

## Goal

Replace the Meta WhatsApp Cloud API transport with Twilio while keeping the
existing bookkeeping pipeline unchanged:

* inbound text → parser → assistant/tools → confirmation or direct channel write;
* categories, amounts, balances, receipts and idempotency;
* 24-hour customer-service window and consent handling;
* delivery status persistence.

## What changed

### Webhook

* `POST /api/whatsapp` now accepts Twilio's `application/x-www-form-urlencoded`
  callback instead of Meta JSON.
* Removed the Meta `GET` verification challenge and `X-Hub-Signature-256` HMAC
  check.
* Added `X-Twilio-Signature` validation with `twilio.validateRequest`, using the
  canonical public URL (`NEXT_PUBLIC_APP_URL` + `/api/whatsapp`) and the sorted
  form fields. Host headers are not trusted for this check. Missing or invalid signatures return 403; unconfigured Twilio returns
  503; oversized bodies return 413.
* Inbound fields: `MessageSid`, `From`, `To`, `Body`, `ProfileName`, `NumMedia`.
* Status callbacks: `MessageStatus`, `ErrorCode`, `ErrorMessage`, mapped to the
  stored delivery enum. `undelivered`/`canceled` become `failed`, `accepted`
  becomes `sent`, and unknown states become `queued`.
* The route has no `GET` handler, so a Meta-style handshake now returns 405.

### Outbound

* `src/lib/integrations/whatsapp.ts` uses the Twilio Node SDK
  (`client.messages.create`) with a 10-second timeout and no automatic retries.
* Free-form text remains gated by the 24-hour window
  (`sendWhatsappText(..., { customerServiceWindowExpiresAt })`).
* Added `sendWhatsappTemplate` for Twilio Content templates outside the window:
  * `TWILIO_REPORT_CONTENT_SID` — five positional variables (workspace, period,
    income, expenses, net);
  * `TWILIO_VERIFICATION_CONTENT_SID` — one positional variable (code).
* Every outbound message sets `StatusCallback` to
  `<NEXT_PUBLIC_APP_URL>/api/whatsapp`.
* Removed the Meta Graph API URL, bearer token, template-name and language
  variables.

### Parser and processor

* `src/lib/whatsapp/twilio.ts` normalises `whatsapp:+237...` addresses, parses
  inbound messages and delivery callbacks, and verifies signatures.
* `src/lib/whatsapp/payload.ts` now carries provider-neutral
  `WhatsappInboundMessage`, `WhatsappMetadata` and `WhatsappStatus` types.
* `src/lib/whatsapp/processor.ts` accepts the normalised event:
  * inbound messages keep the `claim_webhook_event` lease, deduplication,
    rate limit, identity/role checks, consent and command routing;
  * status callbacks keep the no-regression delivery ranking and error fields.
* `src/lib/whatsapp/signature.ts` (Meta HMAC helpers) was deleted. Shared
  constant-time comparison now lives in `src/lib/security/safe-equal.ts`.

### Configuration

Required:

* `TWILIO_ACCOUNT_SID`
* `TWILIO_AUTH_TOKEN`
* `TWILIO_WHATSAPP_NUMBER` (E.164 sender; `whatsapp:` is added by the adapter)

Optional:

* `TWILIO_REPORT_CONTENT_SID`
* `TWILIO_VERIFICATION_CONTENT_SID`

Updated `.env.example`, `.dev.vars.example`, deployment docs, security docs,
architecture overview, API reference, README, AGENTS.md and legal provider
copy. The settings page and admin integration status read the Twilio number and
credentials.

## Twilio console checklist

1. Create or open the Twilio WhatsApp sender (sandbox for testing).
2. Set the inbound webhook to `https://<your-domain>/api/whatsapp` (POST).
3. Set the status callback to the same URL.
4. Copy the Account SID and Auth Token into the server environment; never expose
   the auth token to the browser.
5. Optional: create approved Content templates and set the two Content SIDs.
6. If using the sandbox, the handset must join the sandbox through Twilio's own
   flow. The app does not ask users to send a join code.

## Verification

| Gate | Result |
| --- | --- |
| `npx tsc --noEmit` | pass |
| `npm run lint` | pass |
| `npm test` | 32 files / 245 tests pass |
| `npm run build` | pass |
| `npx playwright test e2e/channels.spec.ts` | 2 tests pass (USSD + Twilio signature/status callback) |
| `npm run test:db` | not run: local Supabase/Docker was unavailable in this environment; no migrations changed |
| `npm run verify:production` | not run for the same database reason; the Twilio readiness check was updated |

Unit coverage added for:

* Twilio form parsing (`Body`, `From`, `To`, `ProfileName`);
* delivery callbacks and `undelivered` → `failed`;
* phone/address normalisation;
* `twilio.getExpectedTwilioSignature` acceptance and tampered/missing signature
  rejection;
* existing English/French/Pidgin command routing.

## Known limits and follow-ups

* Free-form replies are impossible outside 24 hours by WhatsApp policy; reports
  and link codes need approved Content templates to arrive outside the window.
* Content template language is selected by the approved template SID, not by a
  per-recipient language variable.
* The scheduled report currently reuses one report Content SID for all locales;
  create locale-specific templates if translated static labels are required.
* Twilio SDK is server-only and the webhook runs on the Node.js runtime. Verify
  it on the Cloudflare OpenNext target before production rollout.
