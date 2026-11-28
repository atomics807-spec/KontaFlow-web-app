# Phase 26 — Pidgin coverage and Growth/Scale pricing

Date: 2026-11-26

## Goal

Finish the Pidgin (Cameroon Pidgin English, locale `pcm`) experience so switching
language changes real content instead of falling back to English, and move the
paid catalogue to the requested monthly prices:

- Growth: **300 FCFA**
- Scale: **700 FCFA**

## Root causes

### Pidgin fallback

The Pidgin dictionaries were built as partial objects that spread the English
dictionary and overrode selected keys. Any key that was never overridden kept
its English value with no visible error. The marketing `pcm` content had the
same problem through a shallow merge of English placeholders.

The public marketing pages only looked translated because their headlines had
been overridden. Dashboard, transactions, admin, settings and onboarding still
had large English sections.

### Prices

Growth and Scale amounts were hard-coded in four places: marketing content,
UI dictionaries, the SQL seed and tests. A stale migration also re-applied the
old amounts.

## What changed

### Pidgin dictionaries

- Rebuilt `src/lib/i18n/dictionaries/pcm.ts` as a complete literal dictionary
  with the same typed shape as `en.ts`. There is no `...en` spread and no
  runtime English fallback.
- Translated the core product surfaces: dashboard, transactions, admin,
  settings, onboarding, common actions, finance, reports, advisor, plans,
  marketing, public pages and Easy Mode.
- Rebuilt `src/lib/content/pcm.ts` as a complete marketing content tree.
  Homepage headlines, problem/solution sections, feature descriptions, plan
  copy, FAQ, contact and legal headings now have Pidgin copy.
- Translated the remaining legal headings in `src/lib/content/legal-pcm.ts`.
- Kept language-neutral strings where translation would be wrong or confusing:
  phone-number placeholders, channel names such as `Web`, `USSD` and
  `WhatsApp`, the iOS `Share > Add to Home Screen` path, fixed opening hours,
  and email interpolation templates.

### Pricing

- `src/lib/content/{en,fr,pcm}.ts`: Growth `9,900` / `9 900` → `300`;
  Scale `29,900` / `29 900` → `700`.
- `src/lib/i18n/dictionaries/{en,fr,pcm}.ts`: pricing labels changed to
  `300` and `700`.
- `supabase/seed.sql`: catalogue now seeds 300 and 700.
- `supabase/migrations/20260101000049_phase25_plan_pricing.sql`: updates
  existing `subscription_plans` rows. Existing subscription records keep the
  price they were sold at; the catalogue and new checkouts use the new prices.
- Unit, SEO and database tests updated to assert the new amounts.

### Regression tests

`tests/pricing-pidgin.test.ts` now guards both fixes:

- the Pidgin dictionary must not import or spread the English dictionary;
- no full English sentence (four or more words) may remain in the main
  workspace sections, with a small explicit allow-list for language-neutral
  strings;
- key marketing labels must be translated;
- Growth and Scale must be `300` and `700` in all three content trees and all
  three dictionaries.

## Verification

| Check | Command | Result |
| --- | --- | --- |
| TypeScript strict | `npm run typecheck` | Pass |
| Lint | `npm run lint` | Pass |
| Unit tests | `npm test` | 32 files, 242 tests passed |
| Database and RLS integration | `npm run test:db` | 381 assertions passed |
| End-to-end | `npm run test:e2e` | 26 journeys passed |
| Production build | `npm run build` | Pass |
| Readiness checks | `npm run verify:production -- --local` | 15 passed, 0 failed |

### Manual preview checks

- `/pcm` renders `Yu business money. Simple. Anywhere.` and Pidgin feature copy.
- Switching from English to Pidgin in the signed-in dashboard lands on
  `/pcm/dashboard` with `Awo, Ariane`, `Moni wey kam in`, `Transaction dem`,
  `Report dem` and `Dis month`. It no longer shows the English dashboard.
- All 12 demo accounts still sign in and reach their expected start page.
- `/en/pricing`, `/fr/pricing` and `/pcm/pricing` each render 300 and 700, with
  no remaining `9,900` or `29,900` values.
- Migration `0049` is applied in the local database; `verify:production`
  reports all 49 migrations present.

## Deployment notes

1. Apply `supabase/migrations/20260101000049_phase25_plan_pricing.sql` before
   deploying the new build. The old migration files are historical and remain
   unchanged; the new migration is the only price update that should run.
2. No environment variable changes are required.
3. Rebuild the preview with the public preview origin so client-side Supabase
   calls use the proxied URL:
   `NEXT_PUBLIC_APP_URL=<origin>`,
   `NEXT_PUBLIC_SUPABASE_URL=<origin>/api/supabase`,
   `SUPABASE_INTERNAL_URL=http://127.0.0.1:54321`.
4. Existing workspace subscriptions are not repriced automatically. Only the
   catalogue and new checkouts change.

## Known language-neutral strings

The visible Pidgin UI still keeps a few technical or fixed labels in English:
`Web, USSD and WhatsApp`, the iOS home-screen path, phone-number placeholders,
opening hours and email templates. These are intentionally not translated
because they are product names, device instructions, or interpolation-only
templates.
