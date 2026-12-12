# Deployment

The app runs on **Vercel**, with **Neon** (Postgres), **Cloudflare R2**
(files) and **Reown** (WalletConnect Cloud). Optional services: **Upstash
Redis** for shared rate limits, **Anthropic** for automatic content checks,
**Telegram** for notices and **Subscan** for old call data.

Every variable is described in [`ENVIRONMENT.md`](ENVIRONMENT.md).

## Order of steps

1. [Neon](#neon): create the database and apply the migrations.
2. [Cloudflare R2](#cloudflare-r2): create the bucket and an API token.
3. [Reown](#reown-walletconnect-cloud): create a project.
4. [Vercel](#vercel): import the repository, set the variables, deploy.
5. Add the deployed domain to Reown's allowed domains.
6. [Moderation](#moderation): make the first admin; optionally set up
   content checks and Telegram.
7. [Legal pages](#legal-pages-and-footer): set your own details and
   redeploy.
8. [Check the deployment](#checking-the-deployment): open **Moderation →
   Status** and fix every item marked Problem.

## Vercel

1. Import the repository at <https://vercel.com/new>. The framework preset
   is **Next.js** (detected). Use Node 22 (see `.nvmrc`); pnpm is picked up
   from `packageManager` in `package.json`.
2. Set the variables under **Settings → Environment Variables**:

   | Name | Value | Environments |
   |---|---|---|
   | `NEXT_PUBLIC_APP_URL` | `https://your-domain` | Production |
   | `NEXT_PUBLIC_APP_URL` | your preview domain | Preview |
   | `NEXT_PUBLIC_DEFAULT_NETWORK` | `enjin-relay` for mainnet, `canary-relay` for testnet | All |
   | `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` | from Reown | All |
   | `DATABASE_URL` | Neon pooled connection string | Production, Preview |
   | `DATABASE_URL_UNPOOLED` | Neon unpooled connection string | Production, Preview |
   | `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | from Cloudflare | Production, Preview |
   | `R2_BUCKET` | bucket name (default `enjin-governance`) | Production, Preview |
   | `R2_ENDPOINT` | `https://<account-id>.r2.cloudflarestorage.com` | Production, Preview |
   | `R2_PUBLIC_URL` | bucket's public URL, or an `https://` placeholder | Production, Preview |
   | `KV_REST_API_URL`, `KV_REST_API_TOKEN` | from Upstash (recommended) | Production, Preview |
   | `GOVERNANCE_ADMIN_PUBLIC_KEYS` | your wallet address(es) | Production, Preview |
   | `ANTHROPIC_API_KEY` | optional, automatic content checks | Production |
   | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `TELEGRAM_MODERATION_CHAT_ID` | optional, notices | Production |
   | `LEGAL_OPERATOR_NAME`, `LEGAL_OPERATOR_ADDRESS`, `LEGAL_CONTACT_EMAIL` | your details | Production, Preview |
   | `LEGAL_CONTACT_PHONE`, `LEGAL_VAT_ID` | optional, imprint | Production, Preview |
   | `NEXT_PUBLIC_SITE_MAINTAINER`, `NEXT_PUBLIC_SOURCE_URL` | your name and source repository | All |
   | `SUBSCAN_API_KEY` | optional, from <https://pro.subscan.io> | Production |
   | `SITE_PASSWORD_STATUS`, `SITE_PASSWORD` | optional, password gate for staging | as needed |

3. Deploy.

Notes:

- File URLs are built from `NEXT_PUBLIC_APP_URL`, so a preview without it
  would hand out `http://localhost:3000` links. Do not file real proposals
  from a preview: the file URL in the EGOV1 record is pinned on chain.
- The production deployment refuses to build such links. While
  `NEXT_PUBLIC_APP_URL` points at localhost there, staging a draft, editing
  a proposal and uploading files or avatars answer `503` with "The site's
  public URL isn't configured." Previews are not checked. See
  [`ENVIRONMENT.md`](ENVIRONMENT.md#app).
- Changing any variable takes effect only on the next deployment.
- Vercel refuses request bodies over 4.5 MB. Uploads are therefore capped
  at 4 MB per file (`lib/uploads/limits.ts`), and large photos are shrunk
  in the browser first.

## Neon

1. Create a project at <https://neon.tech>.
2. Copy both connection strings: the **pooled** one (host contains
   `-pooler`) for `DATABASE_URL` and the **unpooled** one for
   `DATABASE_URL_UNPOOLED`.
3. Apply the migrations:

   ```bash
   DATABASE_URL_UNPOOLED="postgres://..." pnpm db:migrate
   ```

   `scripts/run-migrations.mjs` applies every `scripts/NNN_*.sql` (or
   `.mjs`) file in order, records each one in a `_migrations` table and
   skips files already recorded. Run it again after every update that adds
   a migration. `--until NNN` applies only the files numbered up to `NNN`
   (see [Migrations that wait for a deploy](#migrations-that-wait-for-a-deploy)).

4. Set `DATABASE_URL` and `DATABASE_URL_UNPOOLED` in Vercel.

Without `DATABASE_URL`, sign-in answers `503`, profiles, comments, drafts,
moderation and security reports are unavailable, and the rest of the app
keeps working from the chain.

### Migrations

| File | Adds |
|---|---|
| `004_proposals_comments_profiles.sql` | Users, sessions, proposals, attachments, comments, reactions, `updated_at` triggers |
| `005_user_verification.sql` | `users.is_verified` (set by hand in the database only) |
| `006_proposal_edits.sql` | Edit timestamp and count on proposals |
| `007_proposal_withdrawal.sql` | Off-chain withdrawal note on proposals |
| `008_auth_nonces.sql` | Sign-in nonces |
| `009_users_per_network_handle.sql` | Handles unique per network instead of globally |
| `010_security_disclosures.sql` | Reports from the `/security` form |
| `011_moderation.sql` | Roles, item state, public action log, reports, posting pauses |
| `012_moderation_settings.sql` | Content-check settings and daily usage per model |
| `013_moderation_keep_state.sql` | Moderation state and reports outlive a deleted draft (foreign keys `ON DELETE SET NULL`) |
| `014_fellowship_referenda.sql` | Which referenda pallet a proposal's index counts in (`referenda` or `fellowshipReferenda`): F#N and #N are different referenda, so an index is unique per network and pallet; the same column on moderation actions |
| `015_drop_proposer_signature.sql` | Drops the never-written `proposals.proposer_signature`. **Only after 2.0 is deployed** (below) |
| `016_moderation_quarantine.sql` | Where a withheld file sits in quarantine (`moderation_state.quarantine_key`). **Before deploying** the release that uses it: until then held uploads are refused with "try again" and hiding a file fails |
| `017_alerts.sql` | Alert profiles, follows, push devices, Telegram links, events and deliveries. Additive: apply before or after the deploy. Without it the alert routes answer 503 |

To apply them by hand instead, run each file in order with
`psql "$DATABASE_URL_UNPOOLED" -f scripts/<file>`. Choose one method:
`004`, `008` and `010` fail if run twice, and the runner only knows about
files it applied itself. If you switch to the runner later, first insert
the applied file names into `_migrations`.

Migrations are forward-only. Keep them backward-compatible (add columns,
don't drop them) for at least one deploy, so a rollback still works.

### Migrations that wait for a deploy

A migration that removes something the running release still uses must
wait until the new release is live. `015` is one: 1.0 inserts
`proposals.proposer_signature` on every draft, 2.0 no longer does.
Dropping it while 1.0 serves makes staging a draft fail there, and a
rollback to 1.0 afterwards fails the same way. So, upgrading from 1.0:

1. Before deploying 2.0: `pnpm db:migrate --until 014`.
2. Deploy 2.0 and check it.
3. Once you won't roll back to 1.0: `pnpm db:migrate`, which applies `015`.

A fresh database for 2.0 can take every migration at once.

### A database migrated by hand

If the SQL files were pasted into the Neon SQL editor instead of applied
with `pnpm db:migrate`, the `_migrations` ledger is missing or empty and
**Moderation → Status** says a migration was "probably applied by hand".
The first files are not idempotent, so the runner stops on such a
database before running anything. Two ways on:

- Record what is in place, then let the runner continue. Name the last
  file that is already applied:

  ```bash
  DATABASE_URL_UNPOOLED="postgres://..." pnpm db:migrate --baseline 013 --until 014
  ```

  `--baseline` writes the ledger rows for the files up to that number
  without running them; `--until` works as above.

- Or keep pasting: run the next file in the SQL editor, then add its
  ledger row, so the status page and a later `pnpm db:migrate` know:

  ```sql
  CREATE TABLE IF NOT EXISTS _migrations (
    filename   TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  INSERT INTO _migrations (filename) VALUES ('014_fellowship_referenda.sql')
    ON CONFLICT (filename) DO NOTHING;
  ```

### Schema overview

| Table | Purpose |
|---|---|
| `users` | One row per SS58 address, with the network its prefix belongs to: handle (unique per network), display name, bio, avatar, `is_verified`. |
| `wallet_sessions` | One row per signed-in session: SHA-256 of the session token, expiry, user agent and IP address. |
| `auth_nonces` | Single-use sign-in nonces with the exact message to sign; deleted when used. |
| `proposals` | Index of every proposal filed through the app. `status` is one of `draft`, `submitted`, `on_chain`, `failed`, `cancelled`. The JSON in R2 is canonical. |
| `proposal_attachments` | Files listed by a proposal, by bucket key. |
| `comments` | Threaded comments per proposal. The author can edit one for 15 minutes after posting; `edited_at` records the last edit, and no history is kept. Deleting one only marks it deleted. |
| `comment_reactions` | Emoji reactions per comment. Not used by the current UI. |
| `security_disclosures` | Reports from `/security`. The IP address is stored only as a SHA-256 hash. |
| `moderation_roles` | Moderator and admin grants, by public key. |
| `moderation_state` | Current state of a proposal, attachment or comment: visible, blurred, hidden or removed. |
| `moderation_actions` | The public moderation log. |
| `moderation_reports` | User reports and automatic flags, open until a moderator decides. |
| `moderation_suspensions` | Posting pauses set by admins, by public key. |
| `moderation_settings` | Key-value rows: the content-check settings (`content_scan`), the content-check health record (`content_scan_health`), and once-per-window gates shared by all servers (`slot:telegram_test` for the Telegram test message, `slot:notice:content_scan_health` for the daily content-check alert). |
| `moderation_scan_usage` | Checks and tokens per day, model and kind, for the daily limit and the cost shown to admins. |
| `alert_profiles`, `alert_devices` | An alert profile (settings, time zone, optionally a wallet's public key) and the browsers that open it, by the SHA-256 of a cookie secret. |
| `alert_follows` | The referenda a profile follows and what it wants to hear about each. |
| `alert_push_subscriptions`, `alert_telegram` | Where alerts go: a browser's push subscription, a linked Telegram chat. |
| `alert_keys` | The VAPID key pair for push and the bot's username. |
| `alert_events`, `alert_deliveries` | What happened on chain and what was sent to whom; the bell's list. Kept 30 days. |
| `alert_cursors`, `alert_link_codes`, `alert_push_tests`, `alert_telegram_updates` | The detector's position and short-lived helpers. |
| `_migrations` | Files applied by `pnpm db:migrate`. |

There is no migration framework by design: flat, forward-only SQL files
are easier to audit.

## Cloudflare R2

1. Create a bucket at <https://dash.cloudflare.com>. The default name in the
   configuration is `enjin-governance`.
2. Create an R2 API token with the **Object Read & Write** permission,
   applied to this bucket only.
3. Leave the bucket's public access off, unless older proposals depend on
   it (see [below](#hidden-files-and-the-buckets-own-url)).
4. Set the `R2_*` variables in Vercel. `R2_PUBLIC_URL` must be set for
   storage to count as configured: use the bucket's public URL if it has
   one, otherwise any `https://` placeholder.
5. Add a lifecycle rule that aborts incomplete multipart uploads after one
   day. A backup that is cut off by the time limit leaves one behind.

Backups (**Moderation → Status → Backup**) use the same token: they are
written under `backups/`, which `/r` never serves, and downloaded through
a signed link valid for five minutes. Building one may take up to five
minutes, so the Vercel plan must allow a function to run that long.

CORS on the bucket is not needed: every write goes through the app's API,
and every read through its `/r` route.

### Files are served by the app, not the bucket

Public reads (proposal JSON, media, avatars) are served from the app's own
origin by the `/r/<key>` route (`app/r/[...key]/route.ts`). It streams the
object from R2 with its stored content type, applies moderation, and allows
cross-origin reads so anyone can fetch and verify proposal JSON. The URLs
the app hands out, including the EGOV1 pointer pinned on chain, are
`https://<app>/r/...`, built from `NEXT_PUBLIC_APP_URL`.

This keeps the on-chain pointer on the app's own domain, independent of
where the bucket lives, and away from the rate-limited `r2.dev` URL.
Because the pointer is fixed at submission, `NEXT_PUBLIC_APP_URL` must be
the final production domain before any mainnet proposal is filed.

### Hidden files and the bucket's own URL

Moderation (blurring, hiding, holds by the automatic check) is enforced by
`/r`. The bucket's own public URL (`r2.dev` or a custom domain), when
enabled, serves any object whose key is known, without asking `/r`. So a
withheld file (held by the check, hidden or removed by a moderator) does
not stay at its public key: it is moved, with its thumbnail, to
`quarantine/<128 random bits>/<name>`, which nobody can guess and the
bucket URL can't list, and moves back if a moderator lets it through
(`lib/moderation/quarantine.ts`, migration `016`). Files that are visible
stay reachable at the bucket URL. Still:

- If no proposal links to the bucket URL, turn public access off.
- Proposals filed before 28 June 2026 pinned the bucket URL in their EGOV1
  record, and turning it off breaks their verification. In that case, keep
  a custom domain (not `r2.dev`) and add a Cloudflare WAF rule on it that
  blocks `/proposals/*/media/*`, so only the JSON stays public there. `/r`
  keeps serving media with moderation applied.
- Legal takedowns use **Delete file**, which removes the object itself and
  works either way.

## Reown (WalletConnect Cloud)

1. Create a project at <https://cloud.reown.com>.
2. Set the app URL to your domain.
3. Copy the project ID into `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID`.
4. Under **Allowed Domains**, add:
   - your production domain,
   - the branch URL of each preview you want to test, e.g.
     `enjin-governance-git-release-v20-<team>.vercel.app` (it stays the
     same for every push to the branch; the per-deployment URLs change),
   - `localhost:3000` for local development.

Avoid `*.vercel.app`: it would let any Vercel app use your project id.
Without a domain in this list, WalletConnect can't open a session from it;
changes take about 15 minutes. The app announces the page's own origin to
the wallet, so previews and production each show their real domain. The
icon comes from `NEXT_PUBLIC_APP_URL`, so it shows even when a preview is
behind Vercel's login.

## Upstash Redis (rate limits)

Rate limits work without it, but each serverless instance then counts on
its own. For limits that hold across instances:

1. Add Upstash Redis through the Vercel Marketplace, or create a database
   in the Upstash console.
2. Make sure `KV_REST_API_URL` and `KV_REST_API_TOKEN` are set. The
   marketplace integration sets them; the names `UPSTASH_REDIS_REST_URL`
   and `UPSTASH_REDIS_REST_TOKEN` also work.

Only the REST URL and token are used. If the store is unreachable, the app
falls back to per-instance counting.

## Moderation

### The first admin

1. Put your wallet address (SS58 on any Enjin network, or the `0x` public
   key) in `GOVERNANCE_ADMIN_PUBLIC_KEYS`. Separate several with commas.
2. Apply the migrations (`011` to `013` are needed).
3. Redeploy and sign in with that wallet. **Moderation** appears in the
   navigation.
4. Grant further moderators and admins under **Moderation → Roles**.
   Admins from the environment cannot be removed in the app.

### Telegram notices (optional)

1. Create a bot with @BotFather and set `TELEGRAM_BOT_TOKEN`.
2. Add the bot to a private chat and set `TELEGRAM_CHAT_ID` to that chat's
   ID. New `/security` reports are posted there.
3. New moderation reports go to the same chat, or to
   `TELEGRAM_MODERATION_CHAT_ID` if set. Set it to `OFF` for no moderation
   notices.
4. Redeploy. As an admin, open **Moderation → Status** and press **Send
   test message**. It posts a short message to the moderators' chat, at
   most once a minute across all admins. If Telegram refuses it, the tab
   says why: the bot token was refused, the chat wasn't found, the bot
   can't post in the chat, Telegram is rate limiting the bot, or Telegram
   couldn't be reached.

### Automatic content checks (optional)

1. Create an API key in the Anthropic Console and set `ANTHROPIC_API_KEY`
   (Production only).
2. Set a monthly spending limit for the key's workspace in the Anthropic
   Console.
3. Redeploy. As an admin, open **Moderation → Settings**, switch the checks
   on, pick the model, choose what is checked and set a daily limit. The
   page lists the supported models with their current prices and an
   estimate per check, and shows this month's usage and cost.

The daily limit is a hard cap: every check is counted before it is sent.
Past it, uploads wait for a moderator and text is not checked until the
next day (UTC). A check that can't be counted, because the database is
failing, isn't sent either. If the settings can't be read, each server
keeps the settings it last read, so a short database outage doesn't
switch the checks off.

### Content-check health

A check can fail for three kinds of reasons (`classifyApiError` in
`lib/moderation/scan.ts`):

- **An outage** passes by itself: a timeout, a connection error, a server
  error, overload or a rate limit. Posting goes on as if the checks were
  off.
- **The item** can't be checked: the API rejects it as input. An upload
  then waits for a moderator; text stays unchecked.
- **A setup problem** doesn't pass by itself: the API key was refused, the
  key may not use the chosen model, the model wasn't found (it may be
  retired), the account is out of credit, or the API no longer accepts the
  request the app sends. A "credit balance too low" answer counts here, as
  running out of credit; it no longer holds the upload for a moderator.
  Uploads and text go through without a check, as during an outage.

A setup problem is recorded in `moderation_settings` under
`content_scan_health`, with when it was first and last seen
(`lib/moderation/scan-health.ts`). While it lasts:

- **Moderation → Status** shows it under Automatic checks → Health.
- **Moderation → Settings** shows a red banner with the problem and when it
  was first and last seen.
- The moderators' Telegram chat gets an alert when a new problem appears,
  at most once a day across all servers.

The next check that gets an answer clears the record. Outages and items
rejected as input leave it alone. To limit database writes, each server
keeps the record in memory, re-reads it every 5 minutes, and refreshes
"last seen" at most every 15 minutes.

## Alerts (optional)

Alerts are off until `NEXT_PUBLIC_ALERTS=ON`. With them on, the navigation
shows a bell, an ongoing referendum an **Alerts** button, and **Account →
Notifications** the settings. `/install` explains installing the site as
an app and works with alerts on or off.

1. Apply migration `017` (`pnpm db:migrate`).
2. Set `NEXT_PUBLIC_ALERTS=ON` and a `CRON_SECRET`, then redeploy.
3. Call the detector every five minutes. On Vercel, add a cron job to
   `vercel.json` (the Hobby plan runs a cron job at most once a day):

   ```json
   { "crons": [{ "path": "/api/cron/watch", "schedule": "*/5 * * * *" }] }
   ```

   Any other scheduler works too:
   `curl -H "Authorization: Bearer $CRON_SECRET" https://<site>/api/cron/watch`.
   Without a scheduler alerts still arrive, but only while somebody has
   the site open: an open page runs a tick when the last one is older than
   five minutes.
4. For Telegram, create a bot with @BotFather (or reuse the notices bot),
   set `TELEGRAM_ALERTS_BOT_TOKEN` and `TELEGRAM_WEBHOOK_SECRET`, redeploy,
   then point the bot at the site once:

   ```bash
   curl "https://api.telegram.org/bot<token>/setWebhook" \
     -d "url=https://<site>/api/telegram/webhook" \
     -d "secret_token=<TELEGRAM_WEBHOOK_SECRET>" \
     -d 'allowed_updates=["message","callback_query"]'
   ```

   A bot has one webhook, so a preview deployment and production need
   separate bots.

What to know:

- The detector watches the default network only. Its first run starts at
  the newest block, so nothing old is announced. A tick reads at most 200
  blocks (the public RPC keeps about 250 blocks of state): after a gap of
  more than 20 minutes the older blocks are skipped and the tick reports
  them as `missedBlocks`.
- Vercel's Deployment Protection on preview deployments blocks Telegram and
  an outside scheduler. The site's own password gate lets both through;
  each checks its own secret.
- Push needs HTTPS and, on iPhone and iPad, the site added to the Home
  Screen (iOS 16.4 or newer). The settings page says so and shows the
  steps.
- Backups contain alert profiles, follows, push devices, Telegram links
  and the push key, but not link codes, the 30-day logs or the detector's
  position. After a restore the bell starts empty and the detector starts
  at the newest block.
- To switch alerts off, set `NEXT_PUBLIC_ALERTS=OFF` and redeploy. Browsers
  that registered the push worker get one that removes itself.

## Legal pages and footer

`/imprint`, `/privacy` and `/terms` are filled from the `LEGAL_*`
variables. The footer links them and the source code at
`NEXT_PUBLIC_SOURCE_URL`; `NEXT_PUBLIC_SITE_MAINTAINER` names the
publisher in search results. The defaults name the original maintainer,
so anyone running their own instance must set their own details.

These pages are built at deploy time. **Redeploy after changing any of
these variables.**

## Checking the deployment

**Moderation → Status** (admins only) is the checklist after every deploy.
Each item is OK, Warning or Problem, with a one-line hint that names the
variable to set. It never shows a secret, key, token or connection string.
**Check again** reloads it.

| Section | Items |
|---|---|
| Database | Reachable; migrations `011`, `012` and `013`, judged by their tables and foreign keys, so migrations applied by hand count too |
| Storage and links | The five R2 settings; the public URL base, with a Problem while it points at localhost in production |
| Rate limits | Shared store or in memory (a Warning in production) |
| Telegram | Bot token, security chat, moderators' chat, and **Send test message** |
| Automatic checks | API key, whether the checks are on and for what, the model, checks today against the daily limit, and health |
| Legal pages | Operator name, contact email and postal address |
| Wallets | WalletConnect project ID |

The tab says whether it judged the deployment as production:
`VERCEL_ENV=production`, or `NODE_ENV=production` off Vercel. Some items
are only a Warning outside production, such as missing legal details or
WalletConnect. The same report is available as JSON from
`GET /api/moderation/status` (`lib/moderation/status.ts`).

## Site password gate (staging)

Set `SITE_PASSWORD_STATUS=ON` and `SITE_PASSWORD` to keep a staging site
private. Visitors enter the password once at `/unlock`. While the gate is
on, the API and `/r` file links are locked too, so turn it off before real
proposals are filed. Changing the password signs everyone out of the gate.
See [`ENVIRONMENT.md`](ENVIRONMENT.md#site-password-gate) for what stays
open.

While the gate is on, `robots.txt` disallows everything and names no
sitemap, and `/sitemap.xml` is an empty list. Both stay reachable, so
crawlers can read them, and every response the gate lets through carries
`X-Robots-Tag: noindex`.

## Search engines

- **`/robots.txt`** (`app/robots.ts`) keeps crawlers out of `/api/`,
  `/account`, `/create`, `/moderation` (but not `/moderation-log`),
  `/unlock`, `/proposals/*/edit` and `/r/`. It allows the public API reads
  the pages make while they render, and points at the sitemap.
- **`/sitemap.xml`** (`app/sitemap.ts`) lists the public pages and every
  referendum of `NEXT_PUBLIC_DEFAULT_NETWORK`, with the date its text last
  changed where the database knows it. It refreshes at most hourly. A slow
  or failing chain or database only shortens the list; it never fails.
- **`/manifest.webmanifest`** (`app/manifest.ts`) lets browsers install the
  site.
- **`X-Robots-Tag: noindex`** is sent by `proxy.ts` on the same private
  areas, for crawlers that arrive by a link anyway. User profiles and other
  networks' referendum pages are marked `noindex` in their page metadata.

All absolute URLs come from `NEXT_PUBLIC_APP_URL`.

## Custom RPC (recommended for production)

Public RPC endpoints are rate-limited. For real traffic:

- **Dwellir** is already the fallback. An account at
  <https://www.dwellir.com> gives a higher quota.
- **OnFinality** is an alternative for relay and matrix.
- **Self-hosted**: run an Enjin node and expose its WebSocket.

Set `NEXT_PUBLIC_ENJIN_RELAY_WSS` (and the others as needed) to your
endpoint and redeploy.

## Custom domain

In Vercel:

1. **Settings → Domains**: add your domain.
2. Add the DNS records Vercel shows.
3. Set `NEXT_PUBLIC_APP_URL` to the domain and redeploy.
4. Add the domain to Reown's allowed domains.

## Security headers

Set in `next.config.mjs`: a Content Security Policy, `X-Frame-Options`,
`X-Content-Type-Options` and `Referrer-Policy`. `connect-src` allows any
`https:` and `wss:` host, so a new RPC provider needs no change there.

## CI

GitHub Actions (`.github/workflows/ci.yml`) runs on pushes and pull
requests to `main`, and by hand. It has two jobs:

- **Verify**: typecheck, lint, knip, `pnpm test` (unit, route and database
  tests) and a production build.
- **Browser tests**: installs Chromium, builds with
  `NEXT_PUBLIC_APP_URL=http://localhost:3100` and runs `pnpm test:e2e`
  against that build. The API, storage and wallet are faked in the
  browser; chain data comes from the public Canary RPC. On failure, the
  Playwright report and test results are kept as an artifact for 14 days.

## Monitoring

No analytics or error tracking is built in. Server errors appear in the
Vercel runtime logs. **Moderation → Status** shows the setup at a glance,
and a failing content-check setup is reported to the moderators' Telegram
chat. RPC and signing errors are shown to the user through
`friendlyError()` (`lib/utils/format-error.ts`).

## Rollback

Vercel keeps previous deployments. To roll back, open **Deployments**,
find the last good one and choose **Promote to Production**.

The database does not roll back with it, which is why migrations must stay
backward-compatible for at least one deploy. After `014` a rollback to 1.0
can't stage drafts (it writes the dropped column); add the column back
with `ALTER TABLE proposals ADD COLUMN IF NOT EXISTS proposer_signature
TEXT;` if you must roll back that far.

## See also

- [`ENVIRONMENT.md`](ENVIRONMENT.md) - every variable
- [`HANDOVER.md`](HANDOVER.md) - secrets inventory, accounts, data export, running moderation
- [`WALLET_INTEGRATION.md`](WALLET_INTEGRATION.md) - Reown setup
- [`../SECURITY.md`](../SECURITY.md) - security model and operator hardening
