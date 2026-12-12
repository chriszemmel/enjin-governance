/**
 * One detector tick: read what happened, decide who hears about it, send.
 *
 *   1. detect   blocks after the cursor, new comments, the 24-hour check
 *   2. route    every new event against every profile (events.ts)
 *   3. deliver  push and Telegram rows whose time has come
 *
 * A lease on the cursor keeps two ticks from running at once. Each step is
 * safe to repeat: events carry a dedupe key, a delivery exists once per
 * event, profile and channel. Delivery is at least once; a crash between
 * "sent" and "marked sent" can repeat one message.
 */

import "server-only"
import { getApi } from "@/lib/chain/api"
import type { ChainConfig } from "@/lib/chain/chains"
import { publicKeyOf } from "@/lib/chain/ss58"
import {
  acquireCursor,
  countNewComments,
  countRecentLimited,
  countUnread,
  finishDelivery,
  followIfAbsent,
  getTelegram,
  insertDelivery,
  insertEvent,
  lastTickAt,
  listDeadlineFollowed,
  listDueDeliveries,
  listProfilesByPublicKeys,
  listPush,
  listRecipients,
  listUnroutedEvents,
  markEventRouted,
  purgeOldAlerts,
  releaseCursor,
  retryDelivery,
  setTelegramBlocked,
  type DueDeliveryRow,
} from "@/lib/db/alerts"
import { loadProposalSeo } from "@/lib/seo/proposal"
import { alertsChain } from "./config"
import { collectChainEvents, deadlineDrafts, readChainRecords, type EventDraft } from "./detect"
import {
  DAILY_LIMIT,
  LIMITED_KINDS,
  quietUntil,
  routeEvent,
  type AlertEvent,
} from "./events"
import { describeEvent, GENERIC_PUSH, summarize, type AlertText } from "./messages"
import { sendPush } from "./push"
import { KEY_MOMENTS, readFollowKinds, readSettings } from "./settings"
import { openButton, sendAlertMessage } from "./telegram"

/** The RPC node keeps state for about 250 blocks; stay inside that. */
const MAX_BLOCKS_PER_TICK = 200
const LEASE_SECONDS = 120
const MAX_ATTEMPTS = 3
/** More alerts than this due at once for one channel become one summary. */
const SUMMARY_ABOVE = 3

type TickResult = {
  ran: boolean
  blocks: number
  events: number
  deliveries: number
  sent: number
  /** Blocks skipped because the tick came too late to read them. */
  missedBlocks: number
}

const rowToEvent = (row: {
  kind: string
  referendum_index: number | null
  payload: unknown
}): AlertEvent =>
  ({ kind: row.kind, index: row.referendum_index ?? 0, payload: row.payload }) as AlertEvent

async function store(network: string, drafts: readonly EventDraft[]): Promise<number> {
  let stored = 0
  for (const d of drafts) {
    const id = await insertEvent({
      network,
      kind: d.kind,
      index: d.index,
      payload: d.payload,
      block: d.block,
      dedupeKey: d.dedupeKey,
    })
    if (id) stored += 1
  }
  return stored
}

/** Follow a referendum for the linked wallets that voted on it or submitted it. */
async function autoFollow(
  chain: ChainConfig,
  drafts: readonly EventDraft[],
  voters: Map<number, Set<string>>,
): Promise<void> {
  for (const [index, keys] of voters) {
    for (const p of await listProfilesByPublicKeys([...keys])) {
      if (!readSettings(p.settings).followVoted) continue
      await followIfAbsent({
        profileId: p.id,
        network: chain.id,
        index,
        kinds: KEY_MOMENTS,
        source: "vote",
      })
    }
  }
  for (const d of drafts) {
    if (d.kind !== "newReferendum") continue
    const proposer = (await loadProposalSeo(chain.id, d.index)).proposer?.address
    if (!proposer) continue
    let key: string
    try {
      key = publicKeyOf(proposer)
    } catch {
      continue
    }
    for (const p of await listProfilesByPublicKeys([key])) {
      if (!readSettings(p.settings).followOwn) continue
      // An own proposal: its votes and comments matter to its author.
      await followIfAbsent({
        profileId: p.id,
        network: chain.id,
        index: d.index,
        kinds: { ...KEY_MOMENTS, votes: true, comments: true },
        source: "own",
      })
    }
  }
}

async function detect(chain: ChainConfig): Promise<Omit<TickResult, "deliveries" | "sent">> {
  const none = { ran: false, blocks: 0, events: 0, missedBlocks: 0 }
  const lease = await acquireCursor({
    network: chain.id,
    source: "blocks",
    seconds: LEASE_SECONDS,
    initial: -1,
  })
  if (!lease) return none

  let position = lease.position
  let ok = false
  try {
    const api = await getApi(chain.rpc, 1)
    const head = (
      await api.rpc.chain.getHeader(await api.rpc.chain.getFinalizedHead())
    ).number.toNumber()

    // The first run starts at the head, so history floods nobody.
    let from = position < 0 ? head + 1 : position + 1
    let missedBlocks = 0
    if (head - from + 1 > MAX_BLOCKS_PER_TICK) {
      missedBlocks = head - from + 1 - MAX_BLOCKS_PER_TICK
      from = head - MAX_BLOCKS_PER_TICK + 1
    }
    let events = 0
    if (from <= head) {
      const records = await readChainRecords(api, from, head)
      const { drafts, voters } = collectChainEvents(chain.id, chain.decimals, records)
      await autoFollow(chain, drafts, voters)
      events += await store(chain.id, drafts)
    }
    events += await store(
      chain.id,
      await deadlineDrafts(api, chain.id, head, await listDeadlineFollowed(chain.id)),
    )
    events += await detectComments(chain)
    const blocks = Math.max(0, head - from + 1)
    position = head
    ok = true
    return { ran: true, blocks, events, missedBlocks }
  } finally {
    await releaseCursor({ network: chain.id, source: "blocks", position, ok }).catch(() => {})
  }
}

/** New comments since the last look, one event per referendum. */
async function detectComments(chain: ChainConfig): Promise<number> {
  const lease = await acquireCursor({
    network: chain.id,
    source: "comments",
    seconds: LEASE_SECONDS,
    initial: Date.now(),
  })
  if (!lease) return 0
  let position = lease.position
  let ok = false
  try {
    const groups = await countNewComments(chain.id, position)
    const stored = await store(
      chain.id,
      groups.map((g) => ({
        kind: "comments" as const,
        index: g.index,
        payload: { count: g.count },
        block: null,
        dedupeKey: `${chain.id}:comments:${g.index}:${g.latestMs}`,
      })),
    )
    position = groups.reduce((max, g) => Math.max(max, g.latestMs), position)
    ok = true
    return stored
  } finally {
    await releaseCursor({ network: chain.id, source: "comments", position, ok }).catch(() => {})
  }
}

/** Match every new event against every profile and write its deliveries. */
export async function routePending(now = new Date()): Promise<number> {
  let written = 0
  for (const row of await listUnroutedEvents(200)) {
    const event = rowToEvent(row)
    for (const r of await listRecipients(row.network, row.referendum_index)) {
      const settings = readSettings(r.settings)
      const channels = routeEvent(event, {
        settings,
        follow: r.follow_kinds == null ? null : readFollowKinds(r.follow_kinds),
        hasPush: r.has_push,
        hasTelegram: r.has_telegram,
      })
      for (const channel of channels) {
        // The bell collects at once; push and Telegram wait out quiet hours.
        const notBefore =
          channel === "bell" ? now : (quietUntil(now, r.time_zone, settings.quietHours) ?? now)
        await insertDelivery({ eventId: row.id, profileId: r.id, channel, notBefore })
        written += 1
      }
    }
    await markEventRouted(row.id)
  }
  return written
}

async function textFor(row: DueDeliveryRow, chain: ChainConfig): Promise<AlertText> {
  const title =
    row.referendum_index == null
      ? null
      : (await loadProposalSeo(chain.id, row.referendum_index).catch(() => null))?.title ?? null
  return describeEvent(rowToEvent(row), {
    proposalTitle: title,
    network: row.network,
    ticker: chain.ticker,
    decimals: chain.decimals,
  })
}

async function fail(row: DueDeliveryRow, reason: string): Promise<void> {
  if (row.attempts + 1 >= MAX_ATTEMPTS) return finishDelivery(row.id, "failed", reason)
  // 5 minutes, then 20.
  const wait = (row.attempts === 0 ? 5 : 20) * 60_000
  return retryDelivery(row.id, new Date(Date.now() + wait), reason)
}

/** Send one profile's due rows on one channel: each alone, or as one summary. */
async function deliverGroup(rows: DueDeliveryRow[], chain: ChainConfig): Promise<number> {
  const first = rows[0]!
  const { profile_id: profileId, channel } = first

  // The daily limit: busy kinds beyond it stay in the bell only.
  const already = await countRecentLimited(profileId, channel, LIMITED_KINDS)
  let room = Math.max(0, DAILY_LIMIT - already)
  const send: DueDeliveryRow[] = []
  for (const row of rows) {
    if (!(LIMITED_KINDS as readonly string[]).includes(row.kind)) send.push(row)
    else if (room > 0) {
      room -= 1
      send.push(row)
    } else await finishDelivery(row.id, "skipped", "daily_limit")
  }
  if (send.length === 0) return 0

  const texts = await Promise.all(send.map((row) => textFor(row, chain)))
  const messages: { text: AlertText; rows: DueDeliveryRow[]; tag: string }[] =
    send.length > SUMMARY_ABOVE
      ? [{ text: summarize(texts), rows: send, tag: "summary" }]
      : send.map((row, i) => ({
          text: texts[i]!,
          rows: [row],
          tag: `${row.kind}-${row.referendum_index ?? "all"}`,
        }))

  let sent = 0
  if (channel === "telegram") {
    const link = await getTelegram(profileId)
    for (const m of messages) {
      if (!link || link.paused || link.blocked) {
        for (const row of m.rows) await finishDelivery(row.id, "skipped", "not_connected")
        continue
      }
      const result = await sendAlertMessage(
        link.chat_id,
        `${m.text.title}\n${m.text.body}`,
        openButton(m.text.path),
      )
      if (result === "blocked") await setTelegramBlocked(profileId, true)
      for (const row of m.rows) {
        if (result === "sent") await finishDelivery(row.id, "sent")
        else if (result === "failed") await fail(row, "telegram_failed")
        else await finishDelivery(row.id, "failed", result)
      }
      if (result === "sent") sent += m.rows.length
    }
    return sent
  }

  const devices = await listPush(profileId)
  const generic = readSettings(first.settings).genericLockScreen
  const badge = await countUnread(profileId).catch(() => undefined)
  for (const m of messages) {
    if (devices.length === 0) {
      for (const row of m.rows) await finishDelivery(row.id, "skipped", "no_device")
      continue
    }
    const outcomes = await Promise.all(
      devices.map((d) =>
        sendPush(d, {
          ...(generic ? GENERIC_PUSH : { title: m.text.title, body: m.text.body }),
          path: m.text.path,
          tag: m.tag,
          badge,
        }),
      ),
    )
    const delivered = outcomes.includes("sent")
    for (const row of m.rows) {
      if (delivered) await finishDelivery(row.id, "sent")
      else if (outcomes.every((o) => o === "gone")) await finishDelivery(row.id, "failed", "gone")
      else await fail(row, "push_failed")
    }
    if (delivered) sent += m.rows.length
  }
  return sent
}

/** Send the push and Telegram rows that are due. */
export async function deliverDue(chain: ChainConfig = alertsChain()): Promise<number> {
  const groups = new Map<string, DueDeliveryRow[]>()
  for (const row of await listDueDeliveries(300)) {
    const key = `${row.profile_id}:${row.channel}`
    groups.set(key, [...(groups.get(key) ?? []), row])
  }
  let sent = 0
  for (const rows of groups.values()) sent += await deliverGroup(rows, chain)
  return sent
}

/** A whole tick. A chain that cannot be read does not stop routing and delivery. */
export async function runTick(): Promise<TickResult> {
  const chain = alertsChain()
  let detected: Omit<TickResult, "deliveries" | "sent"> = {
    ran: false,
    blocks: 0,
    events: 0,
    missedBlocks: 0,
  }
  try {
    detected = await detect(chain)
  } catch {
    // The next tick reads from the same cursor.
  }
  const deliveries = await routePending()
  const sent = await deliverDue(chain)
  if (Math.random() < 0.02) await purgeOldAlerts().catch(() => {})
  return { ...detected, deliveries, sent }
}

/** How often the scheduler is expected to call; an open page fills in when it does not. */
const TICK_INTERVAL_MS = 5 * 60_000

/** Whether the last successful tick is older than the interval. */
export async function tickIsDue(): Promise<boolean> {
  const last = await lastTickAt(alertsChain().id)
  return !last || Date.now() - last.getTime() > TICK_INTERVAL_MS
}
