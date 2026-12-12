# Changelog

All notable changes to Enjin Governance. Versions follow
[semantic versioning](https://semver.org/); dates are UTC.

## Unreleased

- **Alerts about referenda (off by default):** with `NEXT_PUBLIC_ALERTS=ON`
  a bell in the navigation lists what happened, an ongoing referendum has an
  **Alerts** button (status changes, a reminder 24 hours before the decision
  period ends, votes, withdrawn votes, comments), and **Account →
  Notifications** chooses what to hear about and where: the bell, push on
  this device, a Telegram chat. No account is needed; the choices are kept
  for the browser, and linking a wallet carries them to other devices and
  follows referenda the wallet voted on or submitted. Quiet hours hold push
  and Telegram until the morning, busy kinds stop at 40 a day per channel,
  and several alerts at once arrive as one summary. Push says it works only
  after the device itself reported a test alert. A Telegram chat is linked
  only after a tap in the chat and a yes on the website. **Delete my alert
  data** removes everything. Needs migration `017`, `CRON_SECRET` and a
  scheduler; see `docs/DEPLOYMENT.md`.
- **Install the app:** `/install` shows how to add the site to the Home
  Screen or the desktop for the device at hand (iPhone and iPad, Android,
  computer), with a one-tap install where the browser offers one. The
  manifest has PNG and maskable icons and shortcuts to Proposals and
  Treasury. The app is the same website in its own window; nothing is
  stored offline.
- **Backups and alerts:** a backup keeps alert profiles, follows, push
  devices and Telegram links, and leaves out link codes, the 30-day alert
  log and the detector's position.
- The privacy policy describes alerts, their cookie and the push and
  Telegram services.

## 2.0.9 - 2026-12-04

- **Claim a `treasury.spend` payout:** since runtime 1082 a `spend_local`
  waits up to 24 days for the next spend period. A referendum whose call is
  `treasury.spend` is paid out as soon as it is enacted, by anyone calling
  `treasury.payout` within 30 days. Its payout step shows Pending, Open (with
  a **Claim payout** button, that asks for a wallet first, confirms the
  amount and where it goes, then signs `treasury.payout`), Paid or Expired
  (the funds stay in the treasury). `spend_local` referenda look and behave
  as before. `treasury.spend` has the same amount limits per track as
  `spend_local`, checked on a fork of mainnet. The confirmation shows what
  the claim costs, and a paid spend shows the block it was claimed in. A
  spend whose entry is gone is looked up in the chain's history, so it reads
  Paid or Expired. When the page can't tell which of several identical open
  spends is the referendum's, it shows Open without the button.
- **New treasury requests are filed as `treasury.spend`:** the create page
  (and the advanced composer's treasury spend) now files
  `treasury.spend(null, amount, beneficiary, null)`, so the payout can be
  claimed as soon as the referendum is enacted instead of waiting up to 24
  days for the next spend period. The create page says so under the
  amount. Referenda filed as `spend_local` before keep their payout step.
- **No more spend-limit notice on runtime 1082:** the create page told
  everyone "This app has no treasury spend limits for runtime spec 1082, so
  it uses spec 1080's". The limits of 1082 are listed now (unchanged, checked
  on a fork of mainnet for every origin, for both calls), and a runtime the
  app hasn't listed yet is held to the lowest known limits without saying so.
  `pnpm test:fork` fails when an upgrade changes a limit.
- **The proposal page says a `treasury.spend` is claimed:** the line under a
  treasury request said the referendum "pays the beneficiary", which is true
  of `spend_local` only. Its spend-limit warning now covers `treasury.spend`.

## 2.0.8 - 2026-12-01

- **Uploads wait for a moderator when the check can't decide:** if the
  automatic content check times out, is rate-limited or fails for any other
  reason, the file is held for a moderator instead of being published. Only
  a clear "allow" publishes a file.
- **Held and hidden files are locked away:** a file moderators hold or hide
  moves out of public reach, including the storage provider's own link, and
  comes back when they approve it.
- **Moderators see what a PDF does before opening it:** the queue lists
  scripts, automatic actions, embedded files and the like, asks before
  opening, and a download saves the file under its real type.
- **Files are named after what they are:** a file can't carry another
  type's extension in its link, its listing or its download.
- **Smaller hardening:** uploads are limited per connection as well as per
  wallet, sign-in refuses Substrate's public development accounts, malformed
  API paths get a plain 400, and proposal files are read straight from
  storage.
- **Long call names wrap:** a call such as
  `whitelist.dispatchWhitelistedCallWithPreimage` stays inside its card on
  a phone.

## 2.0.7 - 2026-11-25

- **sENJ votes count at their ENJ value:** runtime 1082 (v1.8.2) counts a
  vote or delegation made with sENJ at the pool's rate when it is cast, not
  1:1 as 2.0.3 said. The vote panel's voting power now multiplies the sENJ
  amount by the pool's stake factor and says so, and the participation chart
  weighs each vote by what the tally holds for it. The voter list shows an
  sENJ vote at that ENJ value with an sENJ badge, so its row compares with
  the ENJ ones; the details show the sENJ amount, the ENJ value and the
  rate. List rows no longer carry the lock (it is in the details), and
  amounts turn compact from 100,000 so a row stays one line on a narrow
  phone. On referendum #20 the chain's tally equals the sum of the counted
  amounts. A vote cast before 1082 keeps counting 1:1.

## 2.0.6 - 2026-11-24

- **Payout dates follow the treasury's own count:** a spend's payout was
  dated at the next multiple of `treasury.spendPeriod`. That held at 14,400
  blocks, but since runtime 1082 the period is 345,600 (24 days) and the
  treasury counts it from `treasury.lastSpendPeriod`, which is not a
  multiple of it. On Enjin Relay the next run is block 18,604,800, not
  18,662,400, so the estimate was four days late. The payout step and the
  search for the block that paid a spend now count from that origin.
- **Your vote shows again:** since runtime 1082 the chain stores each vote
  as the vote cast next to what the tally counts for it, and the app still
  read the old shape. Votes landed as signed, but right after voting the
  panel offered "Cast your vote" again with no way to remove the vote, the
  locked-balance panel failed for anyone with an active vote, and a
  referendum's vote list said no votes had been cast (referendum 20 had
  21). All of them read both shapes now.
- **Fellowship Retry keeps your choice:** when a fellowship vote did land
  but the app reported it lost, Retry could sign Nay for a member who chose
  Aye, and the success card could name the wrong side. Both now use the
  choice you signed.
- **The vote total has room on a phone:** "1,695,758.73 ENJ" no longer
  breaks before "ENJ". The voter count takes only its own width, and on the
  narrowest phones the two tiles stack.
- **Checked before it ships:** CI now fails when it finds no tests, and when
  coverage of `lib/governance` or `lib/auth` drops below its floor.
  TypeScript checks every indexed read (`noUncheckedIndexedAccess`).
  Component tests drive the vote, delegation, fellowship and sign-request
  UI and check what reaches the signer; `pnpm test:fork` runs every signing
  flow on a fork of Enjin Relay mainnet. The README's test count comes from
  CI. `docs/security/tx-signing-review.md` reviews every place the app
  signs.

## 2.0.5 - 2026-11-18

- **Payout dates survive a change of the spend period:** a paid-out spend
  is dated by finding the spend period that awarded it, and that search
  used today's `treasury.spendPeriod`. Canary's runtime 1082 changed it
  from 14,400 to 345,600, so spends paid earlier lost their "paid at"
  block and date. The search now uses the period that was in force when
  the spend was enacted, read from the archive node.

## 2.0.4 - 2026-11-18

- **"Rejected 1 hour ago", not "Rejected on 1 hour ago":** within a day of
  its result, a finished referendum's title now says how long ago it
  happened. "on" only goes in front of a date, such as "Rejected on Sep
  22". This applies to approved, enacted, paid out, rejected, timed out,
  cancelled and killed alike.

## 2.0.3 - 2026-11-13

- **sENJ votes, said plainly:** the chain counts sENJ 1:1 like ENJ, for
  approval and for support, not by what it is worth. The vote panel now
  says so when sENJ is the source, and that locked sENJ keeps collecting
  staking rewards but can't be unbonded or transferred until the lock
  ends. The docs say the same.
- **Voting power in ENJ, with its sum:** the vote panel shows voting power
  in ENJ with the amount times conviction under it, such as "1,234,567.89
  sENJ × 6", so a 6x vote no longer reads as six times the balance.
- **sENJ balance on two lines:** the source picker puts the sENJ amount
  and what it is worth on separate lines, so seven-digit balances don't
  wrap on a phone.
- **sENJ votes keep their unit:** a vote's detail dialog showed sENJ votes
  as ENJ. It now shows the sENJ amount.

## 2.0.2 - 2026-11-13

- **The decision chip only warns when it should:** "Short on support"
  used to show whenever a referendum sat below today's requirement, which
  is most of the time even for one that will pass. The chip now works out,
  with the runtime's own rounding, whether and when today's votes meet
  both curves before the decision period ends. "On course" says when it
  would pass if the votes hold. The yellow warning stays for referenda
  that can't make it, with the support or approval still missing and the
  deadline. A referendum without a decision deposit, still preparing,
  queued or without votes gets a grey chip.
- **Tap the chip for the details:** a card under it explains the state in
  plain words: when the votes meet the curves, how long the track
  confirms, and what is missing by when.
- **Clearer charts:** while a referendum is on course, each chart shows a
  clock instead of a warning and marks where the falling requirement
  meets today's value. The captions name the minimum at the end in ENJ.
- **Docs: how much support a referendum needs:** a new section lists every
  track's minimum support at the end of its decision period and how much
  faster more support passes, read live from Enjin Relay.

## 2.0.1 - 2026-11-11

- **Addresses in backticks are address chips too:** a code span that holds
  exactly one valid address now shows as the same chip as a bare address,
  with its identicon, copy and profile link. Anything else in backticks,
  such as an EVM address or a call name, stays code.
- **A clearer place-deposit button:** the button now says "Connect to
  place" or "Place deposit", with "Reserves 12,500 ENJ · refundable when
  it ends" under it instead of the amount squeezed in beside the label, so
  nothing wraps on a phone. On a phone the decision deposit takes its own
  row in a referendum's details.
- **Accurate deposit note:** the "Decision deposit not yet placed" box no
  longer says voting only opens once the deposit is placed. It now says
  whoever places the deposit can reclaim it once the referendum ends,
  unless it is killed.

## 2.0.0 - 2026-11-11

Everything since 1.0.0 in one release: the patches 1.1 to 1.9 below.
Highlights:

- **Better proposals:** Markdown text with inline images, tables and
  address chips, a live preview, and a title, text and EGOV1 record for
  any call, not just treasury spends.
- **Moderation:** reports, a review queue, roles by wallet, posting
  pauses and a public moderation log, with optional automatic checks,
  a status page and one-click backups for admins.
- **Legal pages:** imprint, privacy policy and terms.
- **Safer by default:** a 4 MB upload limit, attachment details checked
  against the stored files, rate limits on every write, and several
  rounds of security review.
- **Found by search engines:** robots.txt, a sitemap and per-page
  metadata.
- **Tested end to end:** route tests, database tests against real
  Postgres, and browser tests in CI.

### Upgrading from 1.0

1. Back up the database (a Neon branch is enough), then run
   `pnpm db:migrate --until 014` for migrations `011` to `014`.
   Don't apply `015` yet: it drops a column 1.0 still writes. If the
   earlier migrations were pasted into a SQL editor by hand, the ledger
   is empty: run `pnpm db:migrate --baseline 013 --until 014` instead,
   naming the last file already applied, or paste `014` by hand as
   before.
2. Set `NEXT_PUBLIC_APP_URL` to the production domain: in production the
   app refuses to stage proposals while it points at localhost.
3. Set `GOVERNANCE_ADMIN_PUBLIC_KEYS` to your wallet to become the first
   admin. Optional: `ANTHROPIC_API_KEY` for automatic checks,
   `TELEGRAM_MODERATION_CHAT_ID` for moderation notices, the `LEGAL_*`
   details, and Upstash (`KV_REST_API_*`) for shared rate limits.
4. Redeploy, then open **Moderation → Status** as an admin: it lists
   anything still missing.
5. Only once 2.0 is live and you won't roll back to 1.0, run
   `pnpm db:migrate` to apply `015`, which drops the never-written
   `proposals.proposer_signature`. 1.0 inserts that column on every
   draft: applied earlier, `015` breaks staging drafts on 1.0 and any
   rollback to it.

See [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) for the details.

### Since 1.9

- **Backups:** admins download one ZIP from Moderation → Status → Backup
  with every table, a restore script, every proposal JSON file and,
  optionally, the uploaded files. Backups are kept in R2 (the newest
  five) and downloaded through a five-minute link.
- **Dependencies:** `pnpm audit` reports nothing, and CI now runs it on
  every change and every Monday (#13); Vitest 5, and newer ESLint and
  PostCSS. Next.js 16.4.6 takes in the November 2026 security release
  (fixed in 16.4.5); the AWS SDK, Vite and PostCSS are current too.
- **Checked on the live 1080 runtime:** with mainnet on spec 1080, the
  treasury tier limits, support against total issuance, deposit refunds,
  Abstain and the Fellowship flow were run again on a Chopsticks fork
  of mainnet.
- **Awaiting deposit:** a card for a treasury request that still waits
  for its decision deposit showed the requested amount right after
  "Awaiting deposit", where it read as the deposit. The amount now stands
  apart as "requests 50,000 ENJ".
- **Moderation area:** on a phone the tabs stay on one row; the public
  log opens in a new tab; a role can be granted with the wallet's address
  in any network's format or its 0x public key, and the wallet is shown
  in the current network's format before granting.
- **Databases migrated by hand:** `pnpm db:migrate` stops, before running
  anything, on a database that has the tables but no migrations ledger
  (the first files would fail on tables that exist).
  `pnpm db:migrate --baseline 013` records the files up to `013` as
  applied without running them. The status page reads migration `015`
  from the table itself, so it is right without a ledger too.
- **Phones:** proposal tables scroll again instead of squeezing a column
  to one letter; sign-in prompts are one link that comes back to the
  page; a dialog opened by touch no longer rings its close button; the
  advanced proposal page says a wallet is needed before its fields
  unlock; a shorter footer that shows the release.
- **Faster proposal pages:** the title and summary come with the page
  from the server, so they show before the chain connection is up. The
  wallet dialog loads only when it's opened.
- **Accessibility:** names for the vote carousel buttons, focus that
  stays in dialogs, and stronger contrast in the light theme.
- **Runtime upgrades** are filed as `system.authorizeUpgrade(code_hash)`
  on Root, with the hash pasted or computed in the browser from the
  `.wasm`; once enacted, anyone applies the file with
  `system.applyAuthorizedUpgrade`. `system.setCode` and the wasm upload
  are gone from the advanced composer. The proposal page shows the code
  hash for both kinds. (#8)
- **Inline proposals** (calls of 128 bytes or less) are decoded on the
  proposal page from the referendum itself; a decided one with the runtime
  of the block it was read at. (#8)
- **Submitting is sturdier:** a batch leaves out a preimage note only
  when an account already noted those bytes (a requested preimage is
  noted again). The advanced composer refuses to sign without a fresh
  referendum count, ignores a double tap while signing in or saving,
  links the draft its batch was built with, and shows success at
  finality, then links the details. A sign-in for another account no
  longer counts. Advanced drafts can be cancelled, then deleted, from
  `/account`. (#8)
- **Treasury tiers follow the runtime's spend limits** for spec 1070 and
  1080 (SmallTipper was offered up to 250 ENJ but mainnet allows 100, so
  such spends failed at enactment). TreasuryAdmin is the top tier at
  25,000,000 ENJ. An unlisted runtime gets a warning, the wizard warns when
  a request is larger than the treasury holds, the proposal page flags an
  ongoing spend above its track's limit, and `/docs` shows the limits per
  spec. (#9)
- **Deposit refunds follow the runtime:** a submission deposit is offered
  for refund only when the referendum was approved or cancelled, and a
  decision deposit once it concluded. A rejected or timed-out
  referendum's submission deposit stays reserved for good; the proposal
  page and the Reserved deposits panel now say so instead of showing a
  Refund button that failed with `BadStatus`. A killed referendum's
  deposits show as slashed.
- **Filing shows what it reserves:** both composers list the submission
  deposit, the preimage deposits for the call and the EGOV1 record (priced
  per byte by the runtime, read with a dry run where the runtime offers
  one), fees and the minimum balance, and only let a proposer continue
  when their free balance covers them. The track's decision deposit is
  shown but no longer required to file: anyone can place it later, and on
  spec 1080 it reaches 250,000 ENJ for BigSpender. The review step no
  longer says the submission deposit is refunded when the referendum is
  decided: it comes back only if the referendum is approved or cancelled.
- **Pools being destroyed:** from spec 1080, sENJ of a nomination pool in
  the Destroying state can't vote or delegate. The vote panel lists such a
  pool disabled with a note and falls back to ENJ; on 1070 it can still
  vote.
- **Migration `015`** drops `proposals.proposer_signature`, which was
  never written (drafts always stored null) and is no longer read or
  inserted. Apply it only after 2.0 is deployed (upgrade step 5);
  `pnpm db:migrate --until 014` applies the earlier ones without it, and
  restoring a backup uses the same option to match the migrations its
  manifest lists.
- **Every admin origin in the advanced composer:** StakingAdmin,
  TreasuryAdmin, LeaseAdmin, FellowshipAdmin, AuctionAdmin,
  MultiTokensAdmin, FuelTanksAdmin, WhitelistAdmin and ParachainsAdmin join
  GeneralAdmin, each mapped to its track and listed in track order.
- **No duplicate referenda on Retry:** when a batch landed but its status
  updates were lost, Retry in either composer finds the referendum it
  filed and links it instead of filing it again with a second deposit.
  Neither composer signs once the account or network changed after
  Review.
- **Sign-in and drafts:** closing the WalletConnect sign-in dialog no
  longer locks the advanced composer. A draft whose batch landed can't be
  cancelled (link it instead). `/account` and `/treasury` find the drafts
  of extension accounts, and the drafts panel offers sign-in when the
  session is for another account.
- **WalletConnect on other domains:** the app announces the page's own
  origin to wallets, so a preview deployment no longer claims to be the
  production site; the icon still comes from `NEXT_PUBLIC_APP_URL`, so a
  preview behind Vercel's login shows it too. When the relay refuses the
  connection, the error says why (the site isn't in the Reown project's
  allowed domains, or the project id is wrong) instead of a generic
  timeout, also while the dialog waits for the wallet.
- **Enjin Wallet on one tap:** while a sign request is on its way to the
  relay, Open in Enjin Wallet keeps its label, dims and shows a spinner;
  it opens the wallet only once the relay has the request (tapped earlier,
  iOS paused the page mid-send and the wallet opened to nothing). A short
  line below says when it takes long. The link opens just the wallet,
  without naming the session, which made Enjin Wallet fetch a request
  twice. Tapping again after coming back without an answer re-sends the
  same request (same id, never a second one).
- **Back from the wallet on iOS:** the page's connection to the
  WalletConnect relay can die while the page is in the background, without
  anyone noticing for 15 seconds or more. A signature given in the wallet
  then showed up late, and the next request did not reach the wallet at
  all, although the button had released itself after four seconds. Coming
  back to the page now replaces the connection, an unacknowledged request
  is sent again over a new one, and the button waits for the relay's
  acknowledgement.
- **Sessions the wallet ended:** when the site is removed from the
  wallet's connected apps, or the session expires, the page shows the
  wallet as disconnected and says so, instead of sending requests nobody
  answers. A restored session is checked with the relay first, and again
  on returning to the tab.
- **Support is measured like the runtime does it:** against active
  issuance (total minus inactive) on spec 1070, against total issuance
  from 1080. Mainnet showed about 28% too little support: about 575M of
  the 2,029M ENJ is inactive.
- **Enact and Payout follow the chain:** an approved referendum's Enact
  stage stays in progress until the scheduler runs the call (mainnet #12
  was enacted a day after approval), read from `scheduler.lookup`, with
  the executed block and result from the archive; a failed call shows as
  failed. While confirming, the estimate uses the requested enactment
  (`After` / `At`) and the track minimum. A treasury `spend_local` gets a
  payout step: next spend period, then paid, from `treasury.proposals`,
  with the block and date it was paid at (read from the archive). Blocks
  that have happened link to the explorer.
- **Decided calls without Subscan:** once a call has run, the runtime drops
  its preimage; the page now reads it from the archive node at the block
  before the referendum was decided, so treasury summaries and payouts of
  decided referenda work without a Subscan key.
- **A calmer lifecycle card:** while anything is still to come it leads
  with the time left (to vote, to confirm, to enactment, to the payout)
  and lists Prepare, Decide, Confirm, Enact and the payout with one date
  each, estimates marked "≈". Confirmation starts where the runtime's alarm
  says rather than at a guess. Once everything has happened the card folds
  to one line ("Paid out 30,000 ENJ", "Enacted on Aug 24"), with every
  event and its block behind Details. Proposal cards say "Voting" or
  "Confirming" with the time left, an approved one its approval date, and
  drop the block number from the footer. Fits a 360 px screen.
- **What is asked comes first:** on a proposal page the treasury request
  (amount, beneficiary, call) now sits above the lifecycle. Proposal cards
  show what a live spend pays next to "Voting", decoded from its call on
  chain rather than taken from the proposer's metadata.
- **Treasury counts include decided spends:** a decided referendum no
  longer carries its track on chain, so the treasury page counted 0
  approved and 0 rejected. Tracks of decided referenda are read from the
  archive one at a time from their raw storage (no old runtime metadata
  needed) by the server, which caches them for good and serves them from
  the CDN, so a phone gets the counts in a couple of seconds without any
  archive read of its own. What the server can't supply the browser reads
  itself, with retries; only if that fails too do the counts say "-".
- **A share image per referendum:** links to a referendum now unfurl with
  its own card - number, track, title, and the amount it requests or what
  it does in words ("Runtime upgrade", "Batch · 4 calls"). Only stable
  facts, no status or tally, so each card is drawn rarely: the CDN keeps it
  for 15 minutes, short enough that a title moderators hide leaves link
  previews soon. Short titles are set large, long ones step down to a floor and are
  cut after four lines; the rest of the card never changes size. The image
  lives at `/og/referendum/<network>/<index>`, so a Canary page shows the
  Canary referendum.
  The site's other pages (home, proposals, treasury, docs, create) share
  the same frame with a short line at the bottom instead of the old
  subtitle and EGOV1 badge.
- **Runtime upgrades in an open tab:** tracks, spend tiers, the support
  denominator and treasury constants are keyed on the runtime's spec
  version and refresh when it changes, instead of keeping the old values
  until a reload.
- **Content checks on the 5.5 models:** Claude Haiku 5.5 is the new default
  (about a tenth of the cost of Haiku 4.5), with Sonnet 5.5 and Opus 5.5 as
  the other choices. A saved Haiku 4.5, Sonnet 5 or Opus 5 moves to Haiku
  5.5 until an admin picks again; their past usage keeps its cost. The
  check allows 4,096 output tokens, since Haiku 5.5 thinks by default and
  thinking counts toward the limit.
- **The Moderation menu entry without the reload:** after signing in, a
  moderator or admin sees Moderation at once instead of after a reload (the
  role was cached from before the sign-in). The browser also remembers which
  wallets signed in with a role on this device, so next time Moderation shows
  as soon as such a wallet connects, before it signs in. Nobody else sees it,
  and the server is never asked about a wallet that hasn't signed in; the
  page and its routes still need the sign-in.
- **Fellowship:** a Fellowship page for runtimes that run one (Enjin and
  Canary Relaychain): members and ranks, what each member's vote counts on
  every track, and every fellowship referendum on its own F# page with the
  lifecycle, the call, a rank-weighted tally (approval by weight, support
  by members voting aye) and the votes. Members vote Aye or Nay there,
  weighted by rank; a rank below the track's minimum is told which rank it
  needs. The menu shows the entry only where the pallets exist.
- **The fast track:** a fellowship referendum that whitelists a call and a
  public WhitelistedCaller referendum that dispatches it show the same four
  steps (fellowship vote, call whitelisted, public vote, dispatch), link
  each other by the call's hash, and compare both tracks' terms with Root's,
  read from the runtime. Until the call is whitelisted, the public one warns
  that enactment would fail with `CallIsNotWhitelisted`.
- **Filing in the Fellowship:** the advanced composer has a Fellowship
  chamber (`/fellowship/new` opens it). Members of rank I and up file a
  fellowship referendum there with a title, summary and text like any
  proposal: whitelist a call by its call data or hash, remove a
  whitelisted call, add, promote, demote or remove a member, or enact a
  raw call. The origin is picked from a dropdown, with the one the change
  needs named below it (amber when another is picked). A call over 128
  bytes is noted as a preimage in the same batch. Anyone can then place
  the decision deposit on the F# page.
- **EGOV1 for fellowship referenda:** an F# carries its pinned record like
  a public referendum: title and summary on the hub and the F# page,
  comments, reports and moderation. Its JSON says
  `"referenda_pallet": "fellowshipReferenda"`, the by-index routes take
  `?pallet=fellowshipReferenda`, and moderation names it F#N.
- **Migration `014`** records which referenda pallet a proposal's index
  counts in, so #7 and F#7 are different proposals: an index is unique per
  network and pallet, and moderation actions keep the pallet too. Apply it
  before deploying 2.0 (upgrade step 1).
- **Abstain:** the vote panel offers Abstain next to Aye and Nay. It casts
  a `SplitAbstain` vote with the whole amount on abstain: it counts toward
  support, not approval, and has no conviction, so nothing stays locked
  once the referendum ends. Your vote card, the voter list and the vote
  details say Abstain, and a tally with only abstain votes says so instead
  of "No votes". The form also picks up an existing vote when your votes
  load after the page, instead of starting empty.
- **Queued referenda:** when a track already decides as many referenda as
  it may (`maxDeciding`: 20 or 10 on the treasury tracks in spec 1080), the
  lifecycle card and the proposal cards say "Queued" instead of counting
  down a prepare period that has ended. While preparing, the card now says
  votes count already, and counts down to when deciding starts rather than
  "until voting opens".
- **Hidden text stays hidden in the API:** `/api/proposals/by-index` and
  `by-indices` leave out the title, summary and text of a proposal that
  moderators hid or removed, and say so in a `moderation` field, as the
  comments route already did. Cards fall back to "Referendum #N". The
  pinned JSON under `/r` stays public by design, since its hash is on
  chain. Personal answers (`/api/auth/me`, `/api/users/me` and a
  proposer's own list) are sent with `Cache-Control: private, no-store`.
- **Links keep their network:** the home page, the proposals list, the
  treasury, `/create` and `/unlock` switch to the network a link's
  `?network=` names, as referendum and Fellowship pages already did.
- **Small fixes:** address chips sit centred on the text around them; an
  active proposal filter shows by the button's border, without a dot; the
  Fellowship cards wrap instead of cutting their second line; a decided F#
  no longer opens with its closed vote panel on a phone.
- **From the final security review:** links to the advanced composer
  choose only the network and the chamber, never the call, origin or
  title (a crafted link could have handed a proposer any call under a
  harmless title); a deleted WalletConnect pairing, whose key is in the
  QR code, no longer disconnects the wallet unless the session is gone
  too. Vite 8.3.3 and Vitest 5.0.3 clear new advisories in the test
  tooling.
- **Browser tests** warm the server's cache of decided tracks first, as
  production keeps it warm, so CI no longer times out on a cold archive.

## 1.9

- **Search:** robots.txt, a sitemap with every referendum, a web app
  manifest, per-page titles, descriptions, canonical URLs and share
  previews, structured data on proposal pages, and noindex on private
  areas. A path with a broken %-escape answers 400 instead of a server
  error.
- **Status page for admins:** Moderation → Status shows the database and
  migrations, storage and the public URL, the rate-limit store,
  Telegram (with a test message), the content checks, the legal details
  and WalletConnect.
- **Content-check health:** a check that fails because of the setup
  (bad key, a model that is no longer available, no credit left) is
  shown in Status and Settings and reported to the moderators' Telegram
  chat once a day. The daily check limit holds even when the database
  fails.
- **Comments** can be edited for 15 minutes after posting.
- **Conviction lock times** now use the runtime's vote-locking period;
  most tracks showed twice the real lock.
- **Reserved deposits:** the preimage holding a referendum's EGOV1
  record asks for confirmation before it is unnoted, and the call of an
  ongoing referendum isn't offered for reclaim.
- **Fixes:** clearing a profile field works; sign-in accepts only the
  Enjin and Canary relay address formats and survives odd proxy headers;
  display names are checked in a normalised form; rate limits on profile
  saves, confirm, cancel, withdraw and comment edits and deletes; the
  site refuses to pin a localhost URL on chain; dropped chain
  connections are closed; a restored wallet session falls back to an
  account it really has.
- **Tests:** database tests against Postgres (PGlite) with the real
  migrations, and Playwright browser tests in CI.
- **Docs:** every document checked against the code and rewritten where
  needed.

## 1.8

- Uploads are limited to 4 MB, the most the hosting accepts; large
  photos are shrunk in the browser first.
- The size, type and hash of each attachment are checked against the
  stored file, and file names can't be disguised.
- The supported AI models live in one table, so a newer model is one
  entry.
- Fixes from a security review: every staged draft version is kept, a
  copied EGOV1 envelope can't block or claim a submission, unsigned
  drafts are private to their proposer, and the daily check limit is a
  hard cap.
- Route tests for every API route that writes data or checks
  permissions, and the fixes they led to: no redirect to another site
  after unlocking, no look-alike handles, comments only on published
  proposals, and a failed undo no longer withdraws again.
- A README with screenshots.

## 1.7

- Content-check settings for admins: on or off, the model, what is
  checked, reject or hold clear violations, a daily limit, and this
  month's usage and cost. Replaces the `CONTENT_SCAN` variable.
- New reports are posted to the moderators' Telegram chat.
- Migrations `012` and `013`.

## 1.6

- Imprint, privacy policy and terms, filled from `LEGAL_*`.
- A footer with legal links, a disclaimer and the AGPL source link.

## 1.5

- Automatic checks of uploads, proposal text and comments; borderline
  items go to the review queue.

## 1.4

- Moderation: reports, a review queue, roles by wallet, posting pauses
  and a public moderation log.
- Migration `011`.

## 1.3

- Advanced proposals get a title, description and EGOV1 record; EGOV1
  1.2.0 adds the `call` and `enactment` sections.

## 1.2

- Proposal text with Markdown, inline images, address chips and a live
  preview; an image viewer and thumbnails.

## 1.1

- An address from another network is converted only after asking.
- Drafts are updated in place, resumed, and linked to their referendum.
- Sign-in from the drafts panel, readable API errors, and long words
  wrap on small screens.

## 1.0.0 - 2026-06-28

First public release: live referenda from the chain, conviction voting
and delegation, treasury proposals with the EGOV1 record, sign-in by
signature, profiles and comments.
