/**
 * SQL for alerts (scripts/017_alerts.sql): profiles and their devices,
 * follows, the Telegram link, push subscriptions, events, deliveries and
 * the detector's cursor.
 *
 * Neon's HTTP client runs every statement on its own, so each function is
 * one statement where it has to be atomic, and a sequence of idempotent
 * ones where it does not.
 */

import "server-only"
import { getSql } from "./client"
import { firstRow } from "./rows"

// ---- profiles ----------------------------------------------------------------

export type AlertProfileRow = {
  id: string
  public_key: string | null
  settings: unknown
  time_zone: string
  created_at: Date
  last_seen_at: Date
}

export async function createProfile(timeZone: string): Promise<AlertProfileRow> {
  const rows = (await getSql()`
    INSERT INTO alert_profiles (time_zone) VALUES (${timeZone}) RETURNING *
  `) as AlertProfileRow[]
  return firstRow(rows, "Alert profile insert returned no row")
}

export async function insertDevice(a: {
  tokenHash: string
  profileId: string
  label: string
}): Promise<void> {
  await getSql()`
    INSERT INTO alert_devices (token_hash, profile_id, label)
    VALUES (${a.tokenHash}, ${a.profileId}, ${a.label})
  `
}

/** The profile a device secret opens, or null. Marks both as seen. */
export async function getProfileByDevice(tokenHash: string): Promise<AlertProfileRow | null> {
  const sql = getSql()
  const rows = (await sql`
    UPDATE alert_profiles p
       SET last_seen_at = NOW()
      FROM alert_devices d
     WHERE d.token_hash = ${tokenHash} AND d.profile_id = p.id
    RETURNING p.*
  `) as AlertProfileRow[]
  if (rows[0]) {
    void sql`UPDATE alert_devices SET last_seen_at = NOW() WHERE token_hash = ${tokenHash}`.catch(
      () => {},
    )
  }
  return rows[0] ?? null
}

export async function saveProfileSettings(
  id: string,
  settings: unknown,
  timeZone: string,
): Promise<void> {
  await getSql()`
    UPDATE alert_profiles
       SET settings = ${JSON.stringify(settings)}::jsonb, time_zone = ${timeZone}
     WHERE id = ${id}
  `
}

/**
 * Link a wallet. When that wallet already has a profile, this browser
 * joins it: the saved settings win, the follows of both are kept, and a
 * Telegram chat or push device the old profile had moves over unless the
 * wallet's profile already has one. Returns the profile now in use.
 */
export async function linkWallet(profileId: string, publicKey: string): Promise<string> {
  const sql = getSql()
  const existing = (await sql`
    SELECT id FROM alert_profiles WHERE public_key = ${publicKey} AND id <> ${profileId} LIMIT 1
  `) as { id: string }[]
  const target = existing[0]?.id
  if (!target) {
    await sql`UPDATE alert_profiles SET public_key = ${publicKey} WHERE id = ${profileId}`
    return profileId
  }
  await sql`
    INSERT INTO alert_follows (profile_id, network, referendum_index, kinds, source, created_at)
    SELECT ${target}, network, referendum_index, kinds, source, created_at
      FROM alert_follows WHERE profile_id = ${profileId}
    ON CONFLICT DO NOTHING
  `
  await sql`
    UPDATE alert_telegram SET profile_id = ${target}
     WHERE profile_id = ${profileId}
       AND NOT EXISTS (SELECT 1 FROM alert_telegram WHERE profile_id = ${target})
  `
  await sql`UPDATE alert_push_subscriptions SET profile_id = ${target} WHERE profile_id = ${profileId}`
  await sql`UPDATE alert_devices SET profile_id = ${target} WHERE profile_id = ${profileId}`
  await sql`DELETE FROM alert_profiles WHERE id = ${profileId}`
  return target
}

export async function unlinkWallet(profileId: string): Promise<void> {
  await getSql()`UPDATE alert_profiles SET public_key = NULL WHERE id = ${profileId}`
}

/** Delete my alert data: the profile and, by cascade, everything tied to it. */
export async function deleteProfile(profileId: string): Promise<void> {
  await getSql()`DELETE FROM alert_profiles WHERE id = ${profileId}`
}

export async function listProfilesByPublicKeys(
  publicKeys: readonly string[],
): Promise<Pick<AlertProfileRow, "id" | "public_key" | "settings">[]> {
  if (publicKeys.length === 0) return []
  return (await getSql()`
    SELECT id, public_key, settings FROM alert_profiles WHERE public_key = ANY(${[...publicKeys]})
  `) as Pick<AlertProfileRow, "id" | "public_key" | "settings">[]
}

// ---- follows -----------------------------------------------------------------

type AlertFollowRow = {
  profile_id: string
  network: string
  referendum_index: number
  kinds: unknown
  source: string
  created_at: Date
}

export async function listFollows(profileId: string, network: string): Promise<AlertFollowRow[]> {
  return (await getSql()`
    SELECT * FROM alert_follows
     WHERE profile_id = ${profileId} AND network = ${network}
     ORDER BY referendum_index DESC
  `) as AlertFollowRow[]
}

export async function upsertFollow(a: {
  profileId: string
  network: string
  index: number
  kinds: unknown
  source: "button" | "vote" | "own"
}): Promise<void> {
  await getSql()`
    INSERT INTO alert_follows (profile_id, network, referendum_index, kinds, source)
    VALUES (${a.profileId}, ${a.network}, ${a.index}, ${JSON.stringify(a.kinds)}::jsonb, ${a.source})
    ON CONFLICT (profile_id, network, referendum_index)
    DO UPDATE SET kinds = EXCLUDED.kinds
  `
}

/** Follow unless the profile already chose something for this referendum. True when added. */
export async function followIfAbsent(a: {
  profileId: string
  network: string
  index: number
  kinds: unknown
  source: "vote" | "own"
}): Promise<boolean> {
  const rows = (await getSql()`
    INSERT INTO alert_follows (profile_id, network, referendum_index, kinds, source)
    VALUES (${a.profileId}, ${a.network}, ${a.index}, ${JSON.stringify(a.kinds)}::jsonb, ${a.source})
    ON CONFLICT DO NOTHING
    RETURNING profile_id
  `) as unknown[]
  return rows.length > 0
}

export async function deleteFollow(
  profileId: string,
  network: string,
  index: number,
): Promise<void> {
  await getSql()`
    DELETE FROM alert_follows
     WHERE profile_id = ${profileId} AND network = ${network} AND referendum_index = ${index}
  `
}

/** Referenda anyone follows with the 24-hour reminder on. */
export async function listDeadlineFollowed(network: string): Promise<number[]> {
  const rows = (await getSql()`
    SELECT DISTINCT referendum_index FROM alert_follows
     WHERE network = ${network} AND (kinds->>'deadline')::boolean IS TRUE
  `) as { referendum_index: number }[]
  return rows.map((r) => r.referendum_index)
}

// ---- Telegram ----------------------------------------------------------------

type AlertTelegramRow = {
  profile_id: string
  chat_id: string
  name: string
  username: string | null
  paused: boolean
  blocked: boolean
  linked_at: Date
}

type LinkCodeRow = {
  code_hash: string
  profile_id: string
  expires_at: Date
  chat_id: string | null
  chat_name: string | null
  chat_username: string | null
}

/** A fresh code replaces any earlier one of the profile. */
export async function createLinkCode(a: {
  profileId: string
  codeHash: string
  expiresAt: Date
}): Promise<void> {
  const sql = getSql()
  await sql`DELETE FROM alert_link_codes WHERE profile_id = ${a.profileId} OR expires_at < NOW()`
  await sql`
    INSERT INTO alert_link_codes (code_hash, profile_id, expires_at)
    VALUES (${a.codeHash}, ${a.profileId}, ${a.expiresAt.toISOString()})
  `
}

/** The chat says "link me": once per code, only while it is valid. */
export async function claimLinkCode(a: {
  codeHash: string
  chatId: string
  name: string
  username: string | null
}): Promise<boolean> {
  const rows = (await getSql()`
    UPDATE alert_link_codes
       SET chat_id = ${a.chatId}, chat_name = ${a.name}, chat_username = ${a.username}
     WHERE code_hash = ${a.codeHash} AND chat_id IS NULL AND expires_at > NOW()
    RETURNING code_hash
  `) as unknown[]
  return rows.length > 0
}

/** Whether a code exists and is still open, without claiming it. */
export async function isLinkCodeOpen(codeHash: string): Promise<boolean> {
  const rows = (await getSql()`
    SELECT 1 FROM alert_link_codes
     WHERE code_hash = ${codeHash} AND chat_id IS NULL AND expires_at > NOW()
  `) as unknown[]
  return rows.length > 0
}

/** The profile's open code: waiting for the chat, or waiting for the website's answer. */
export async function getLinkCode(profileId: string): Promise<LinkCodeRow | null> {
  const rows = (await getSql()`
    SELECT * FROM alert_link_codes
     WHERE profile_id = ${profileId} AND expires_at > NOW()
     ORDER BY created_at DESC LIMIT 1
  `) as LinkCodeRow[]
  return rows[0] ?? null
}

/**
 * The website says "yes, link it". Consumes the claimed code in one
 * statement, so two confirms cannot both link. A chat linked elsewhere
 * moves to this profile.
 */
export async function confirmLink(profileId: string): Promise<AlertTelegramRow | null> {
  const sql = getSql()
  const codes = (await sql`
    DELETE FROM alert_link_codes
     WHERE profile_id = ${profileId} AND chat_id IS NOT NULL AND expires_at > NOW()
    RETURNING *
  `) as LinkCodeRow[]
  const code = codes[0]
  if (!code?.chat_id) return null
  await sql`DELETE FROM alert_telegram WHERE chat_id = ${code.chat_id} OR profile_id = ${profileId}`
  const rows = (await sql`
    INSERT INTO alert_telegram (profile_id, chat_id, name, username)
    VALUES (${profileId}, ${code.chat_id}, ${code.chat_name ?? ""}, ${code.chat_username})
    RETURNING *
  `) as AlertTelegramRow[]
  return rows[0] ?? null
}

export async function dropLinkCodes(profileId: string): Promise<void> {
  await getSql()`DELETE FROM alert_link_codes WHERE profile_id = ${profileId}`
}

export async function getTelegram(profileId: string): Promise<AlertTelegramRow | null> {
  const rows = (await getSql()`
    SELECT * FROM alert_telegram WHERE profile_id = ${profileId}
  `) as AlertTelegramRow[]
  return rows[0] ?? null
}

export async function getTelegramByChat(chatId: string): Promise<AlertTelegramRow | null> {
  const rows = (await getSql()`
    SELECT * FROM alert_telegram WHERE chat_id = ${chatId}
  `) as AlertTelegramRow[]
  return rows[0] ?? null
}

/** The profile a linked chat belongs to. */
export async function getProfileByChat(chatId: string): Promise<AlertProfileRow | null> {
  const rows = (await getSql()`
    SELECT p.* FROM alert_profiles p JOIN alert_telegram t ON t.profile_id = p.id
     WHERE t.chat_id = ${chatId}
  `) as AlertProfileRow[]
  return rows[0] ?? null
}

export async function setTelegramPaused(chatId: string, paused: boolean): Promise<void> {
  // A message from the chat also proves the bot is not blocked.
  await getSql()`
    UPDATE alert_telegram SET paused = ${paused}, blocked = FALSE WHERE chat_id = ${chatId}
  `
}

export async function setTelegramBlocked(profileId: string, blocked: boolean): Promise<void> {
  await getSql()`UPDATE alert_telegram SET blocked = ${blocked} WHERE profile_id = ${profileId}`
}

export async function deleteTelegram(profileId: string): Promise<void> {
  await getSql()`DELETE FROM alert_telegram WHERE profile_id = ${profileId}`
}

/** False when this Telegram update was handled before. */
export async function markUpdateSeen(updateId: number): Promise<boolean> {
  const rows = (await getSql()`
    INSERT INTO alert_telegram_updates (update_id) VALUES (${updateId})
    ON CONFLICT DO NOTHING RETURNING update_id
  `) as unknown[]
  return rows.length > 0
}

// ---- push --------------------------------------------------------------------

export type AlertPushRow = {
  id: string
  profile_id: string
  endpoint: string
  p256dh: string
  auth: string
  label: string
  failures: number
  created_at: Date
  last_ok_at: Date | null
  verified_at: Date | null
}

/** At most this many push devices per profile; the oldest makes room. */
const MAX_PUSH_DEVICES = 5

export async function listPush(profileId: string): Promise<AlertPushRow[]> {
  return (await getSql()`
    SELECT * FROM alert_push_subscriptions WHERE profile_id = ${profileId} ORDER BY created_at
  `) as AlertPushRow[]
}

/** Save a browser's subscription. An endpoint seen before moves to this profile. */
export async function savePush(a: {
  profileId: string
  endpoint: string
  p256dh: string
  auth: string
  label: string
}): Promise<AlertPushRow> {
  const sql = getSql()
  const rows = (await sql`
    INSERT INTO alert_push_subscriptions (profile_id, endpoint, p256dh, auth, label)
    VALUES (${a.profileId}, ${a.endpoint}, ${a.p256dh}, ${a.auth}, ${a.label})
    ON CONFLICT (endpoint) DO UPDATE
      SET profile_id = EXCLUDED.profile_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth,
          label = EXCLUDED.label, failures = 0
    RETURNING *
  `) as AlertPushRow[]
  await sql`
    DELETE FROM alert_push_subscriptions
     WHERE profile_id = ${a.profileId}
       AND id NOT IN (
         SELECT id FROM alert_push_subscriptions
          WHERE profile_id = ${a.profileId}
          ORDER BY created_at DESC LIMIT ${MAX_PUSH_DEVICES}
       )
  `
  return firstRow(rows, "Push subscription insert returned no row")
}

export async function deletePush(profileId: string, id: string): Promise<boolean> {
  const rows = (await getSql()`
    DELETE FROM alert_push_subscriptions WHERE id = ${id} AND profile_id = ${profileId}
    RETURNING id
  `) as unknown[]
  return rows.length > 0
}

/** The push service says this subscription is gone (404 or 410). */
export async function deletePushById(id: string): Promise<void> {
  await getSql()`DELETE FROM alert_push_subscriptions WHERE id = ${id}`
}

export async function markPushResult(id: string, ok: boolean): Promise<void> {
  if (ok) {
    await getSql()`
      UPDATE alert_push_subscriptions SET last_ok_at = NOW(), failures = 0 WHERE id = ${id}
    `
  } else {
    await getSql()`UPDATE alert_push_subscriptions SET failures = failures + 1 WHERE id = ${id}`
  }
}

export async function createPushTest(tokenHash: string, subscriptionId: string): Promise<void> {
  await getSql()`
    INSERT INTO alert_push_tests (token_hash, subscription_id)
    VALUES (${tokenHash}, ${subscriptionId})
  `
}

/** The device reports a test alert. Single use; marks the subscription verified. */
export async function arrivePushTest(tokenHash: string): Promise<boolean> {
  const sql = getSql()
  const rows = (await sql`
    UPDATE alert_push_tests SET arrived_at = NOW()
     WHERE token_hash = ${tokenHash} AND arrived_at IS NULL
       AND created_at > NOW() - INTERVAL '10 minutes'
    RETURNING subscription_id
  `) as { subscription_id: string }[]
  const id = rows[0]?.subscription_id
  if (!id) return false
  await sql`
    UPDATE alert_push_subscriptions SET verified_at = NOW(), last_ok_at = NOW() WHERE id = ${id}
  `
  return true
}

export async function getKey<T>(name: string): Promise<T | null> {
  const rows = (await getSql()`SELECT value FROM alert_keys WHERE name = ${name}`) as {
    value: T
  }[]
  return rows[0]?.value ?? null
}

/** Store a key unless one exists; two first calls at once both read the winner. */
export async function putKeyIfAbsent<T>(name: string, value: T): Promise<T> {
  const sql = getSql()
  await sql`
    INSERT INTO alert_keys (name, value) VALUES (${name}, ${JSON.stringify(value)}::jsonb)
    ON CONFLICT DO NOTHING
  `
  const stored = await getKey<T>(name)
  if (stored === null) throw new Error(`Alert key ${name} could not be stored`)
  return stored
}

// ---- events and deliveries ------------------------------------------------------

type AlertEventRow = {
  id: string
  network: string
  kind: string
  referendum_index: number | null
  payload: unknown
  block_number: string | null
  created_at: Date
}

/** Record an event once. Null when its dedupe key is already there. */
export async function insertEvent(a: {
  network: string
  kind: string
  index: number | null
  payload: unknown
  block: number | null
  dedupeKey: string
}): Promise<string | null> {
  const rows = (await getSql()`
    INSERT INTO alert_events (network, kind, referendum_index, payload, block_number, dedupe_key)
    VALUES (${a.network}, ${a.kind}, ${a.index}, ${JSON.stringify(a.payload)}::jsonb, ${a.block}, ${a.dedupeKey})
    ON CONFLICT (dedupe_key) DO NOTHING
    RETURNING id
  `) as { id: string }[]
  return rows[0]?.id ?? null
}

export async function listUnroutedEvents(limit: number): Promise<AlertEventRow[]> {
  return (await getSql()`
    SELECT * FROM alert_events WHERE routed_at IS NULL ORDER BY id LIMIT ${limit}
  `) as AlertEventRow[]
}

export async function markEventRouted(id: string): Promise<void> {
  await getSql()`UPDATE alert_events SET routed_at = NOW() WHERE id = ${id}`
}

type RecipientRow = {
  id: string
  settings: unknown
  time_zone: string
  /** The profile's follow of this referendum, null when it has none. */
  follow_kinds: unknown
  has_push: boolean
  has_telegram: boolean
}

/** Every profile with what routing needs. `index` null: a platform-wide event. */
export async function listRecipients(
  network: string,
  index: number | null,
): Promise<RecipientRow[]> {
  return (await getSql()`
    SELECT p.id, p.settings, p.time_zone, f.kinds AS follow_kinds,
           EXISTS (SELECT 1 FROM alert_push_subscriptions s WHERE s.profile_id = p.id) AS has_push,
           EXISTS (SELECT 1 FROM alert_telegram t
                    WHERE t.profile_id = p.id AND NOT t.paused AND NOT t.blocked) AS has_telegram
      FROM alert_profiles p
      LEFT JOIN alert_follows f
        ON f.profile_id = p.id AND f.network = ${network} AND f.referendum_index = ${index}
  `) as RecipientRow[]
}

export async function insertDelivery(a: {
  eventId: string
  profileId: string
  channel: "bell" | "push" | "telegram"
  notBefore: Date
}): Promise<void> {
  // The bell has nothing to send: its row is the inbox entry.
  const status = a.channel === "bell" ? "sent" : "pending"
  await getSql()`
    INSERT INTO alert_deliveries (event_id, profile_id, channel, status, not_before, sent_at)
    VALUES (${a.eventId}, ${a.profileId}, ${a.channel}, ${status}, ${a.notBefore.toISOString()},
            ${a.channel === "bell" ? new Date().toISOString() : null})
    ON CONFLICT (event_id, profile_id, channel) DO NOTHING
  `
}

export type DueDeliveryRow = {
  id: string
  profile_id: string
  channel: "push" | "telegram"
  attempts: number
  event_id: string
  network: string
  kind: string
  referendum_index: number | null
  payload: unknown
  settings: unknown
}

/** Push and Telegram rows whose time has come, oldest first. */
export async function listDueDeliveries(limit: number): Promise<DueDeliveryRow[]> {
  return (await getSql()`
    SELECT d.id, d.profile_id, d.channel, d.attempts, e.id AS event_id, e.network, e.kind,
           e.referendum_index, e.payload, p.settings
      FROM alert_deliveries d
      JOIN alert_events e ON e.id = d.event_id
      JOIN alert_profiles p ON p.id = d.profile_id
     WHERE d.status = 'pending' AND d.channel <> 'bell' AND d.not_before <= NOW()
     ORDER BY d.id
     LIMIT ${limit}
  `) as DueDeliveryRow[]
}

export async function finishDelivery(
  id: string,
  status: "sent" | "failed" | "skipped",
  error: string | null = null,
): Promise<void> {
  await getSql()`
    UPDATE alert_deliveries
       SET status = ${status}, error = ${error}, attempts = attempts + 1,
           sent_at = CASE WHEN ${status} = 'sent' THEN NOW() ELSE sent_at END
     WHERE id = ${id}
  `
}

/** Try again later: back to pending with a new time. */
export async function retryDelivery(id: string, notBefore: Date, error: string): Promise<void> {
  await getSql()`
    UPDATE alert_deliveries
       SET attempts = attempts + 1, not_before = ${notBefore.toISOString()}, error = ${error}
     WHERE id = ${id}
  `
}

/** Alerts of the limited kinds this channel sent this profile in the last 24 hours. */
export async function countRecentLimited(
  profileId: string,
  channel: "push" | "telegram",
  kinds: readonly string[],
): Promise<number> {
  const rows = (await getSql()`
    SELECT COUNT(*)::int AS n
      FROM alert_deliveries d JOIN alert_events e ON e.id = d.event_id
     WHERE d.profile_id = ${profileId} AND d.channel = ${channel} AND d.status = 'sent'
       AND d.sent_at > NOW() - INTERVAL '24 hours' AND e.kind = ANY(${[...kinds]})
  `) as { n: number }[]
  return rows[0]?.n ?? 0
}

type InboxRow = {
  id: string
  read_at: Date | null
  created_at: Date
  network: string
  kind: string
  referendum_index: number | null
  payload: unknown
}

export async function listInbox(profileId: string, limit: number): Promise<InboxRow[]> {
  return (await getSql()`
    SELECT d.id, d.read_at, e.created_at, e.network, e.kind, e.referendum_index, e.payload
      FROM alert_deliveries d JOIN alert_events e ON e.id = d.event_id
     WHERE d.profile_id = ${profileId} AND d.channel = 'bell'
     ORDER BY d.id DESC
     LIMIT ${limit}
  `) as InboxRow[]
}

export async function countUnread(profileId: string): Promise<number> {
  const rows = (await getSql()`
    SELECT COUNT(*)::int AS n FROM alert_deliveries
     WHERE profile_id = ${profileId} AND channel = 'bell' AND read_at IS NULL
  `) as { n: number }[]
  return rows[0]?.n ?? 0
}

export async function markInboxRead(profileId: string): Promise<void> {
  await getSql()`
    UPDATE alert_deliveries SET read_at = NOW()
     WHERE profile_id = ${profileId} AND channel = 'bell' AND read_at IS NULL
  `
}

// ---- the detector's cursor ---------------------------------------------------------

/**
 * Take the lease on a cursor for `seconds`, creating it at `initial` on the
 * first run. Null when another tick holds it.
 */
export async function acquireCursor(a: {
  network: string
  source: string
  seconds: number
  initial: number
}): Promise<{ position: number } | null> {
  const until = new Date(Date.now() + a.seconds * 1000).toISOString()
  const rows = (await getSql()`
    INSERT INTO alert_cursors (network, source, position, lease_until)
    VALUES (${a.network}, ${a.source}, ${a.initial}, ${until})
    ON CONFLICT (network, source) DO UPDATE
      SET lease_until = EXCLUDED.lease_until, updated_at = NOW()
      WHERE alert_cursors.lease_until IS NULL OR alert_cursors.lease_until < NOW()
    RETURNING position
  `) as { position: string }[]
  return rows[0] ? { position: Number(rows[0].position) } : null
}

/** Give the lease back, moving the cursor when the tick got somewhere. */
export async function releaseCursor(a: {
  network: string
  source: string
  position: number
  ok: boolean
}): Promise<void> {
  await getSql()`
    UPDATE alert_cursors
       SET position = ${a.position}, lease_until = NULL, updated_at = NOW(),
           last_ok_at = CASE WHEN ${a.ok} THEN NOW() ELSE last_ok_at END
     WHERE network = ${a.network} AND source = ${a.source}
  `
}

/** When the last tick on this network succeeded, or null. */
export async function lastTickAt(network: string): Promise<Date | null> {
  const rows = (await getSql()`
    SELECT last_ok_at FROM alert_cursors WHERE network = ${network} AND source = 'blocks'
  `) as { last_ok_at: Date | null }[]
  return rows[0]?.last_ok_at ?? null
}

/** New comments on published referenda since `sinceMs`, counted per referendum. */
export async function countNewComments(
  network: string,
  sinceMs: number,
): Promise<{ index: number; count: number; latestMs: number }[]> {
  const rows = (await getSql()`
    SELECT p.referendum_index AS index, COUNT(*)::int AS count,
           (EXTRACT(EPOCH FROM MAX(c.created_at)) * 1000)::bigint AS latest
      FROM comments c JOIN proposals p ON p.id = c.proposal_id
     WHERE p.network = ${network} AND p.status = 'on_chain' AND p.referendum_index IS NOT NULL
       AND p.referenda_pallet = 'referenda'
       AND c.is_deleted = FALSE
       AND c.created_at > to_timestamp(${sinceMs}::double precision / 1000)
     GROUP BY p.referendum_index
  `) as { index: number; count: number; latest: string }[]
  return rows.map((r) => ({ index: r.index, count: r.count, latestMs: Number(r.latest) }))
}

/** Keep 30 days of events (and, by cascade, their deliveries); drop stale helpers. */
export async function purgeOldAlerts(): Promise<void> {
  const sql = getSql()
  await sql`DELETE FROM alert_events WHERE created_at < NOW() - INTERVAL '30 days'`
  await sql`DELETE FROM alert_link_codes WHERE expires_at < NOW()`
  await sql`DELETE FROM alert_telegram_updates WHERE created_at < NOW() - INTERVAL '2 days'`
  await sql`DELETE FROM alert_push_tests WHERE created_at < NOW() - INTERVAL '1 day'`
}
