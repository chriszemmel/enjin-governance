/**
 * The detector: what happened on the chain since the last look.
 *
 * Two kinds of detection. An event scan reads `system.events` of every
 * finalized block after the cursor (votes and withdrawals leave no trace
 * in state, so they can only be seen as they happen). A level check
 * computes what is true right now ("the decision period of #22 ends
 * within 24 hours"). Both give events with a deterministic dedupe key, so
 * running a tick twice records nothing twice.
 *
 * `collectChainEvents` is pure and takes plain records, so the mapping is
 * tested without a chain.
 */

import type { ApiPromise } from "@polkadot/api"
import { publicKeyOf } from "@/lib/chain/ss58"
import { getReferendum } from "@/lib/governance/referenda"
import { findTrack, getTracks } from "@/lib/governance/tracks"
import { isLargeVote, type AlertEvent, type StatusName } from "./events"

/** One chain event as plain data: `data` keyed by the field names, JSON values. */
export type ChainRecord = {
  block: number
  section: string
  method: string
  data: Record<string, unknown>
}

export type EventDraft = AlertEvent & { block: number | null; dedupeKey: string }

const STATUS_OF: Record<string, StatusName> = {
  DecisionStarted: "deciding",
  ConfirmStarted: "confirming",
  ConfirmAborted: "confirmAborted",
  // `Confirmed` fires in the same block; one alert is enough.
  Approved: "approved",
  Rejected: "rejected",
  TimedOut: "timedOut",
  Cancelled: "cancelled",
  Killed: "killed",
}

/** A u128 from JSON: a number while it is small, a hex string when it is not. */
function toBigInt(value: unknown): bigint {
  try {
    if (typeof value === "bigint") return value
    if (typeof value === "number") return BigInt(Math.trunc(value))
    if (typeof value === "string" && value !== "") return BigInt(value.replace(/,/g, ""))
  } catch {
    // fall through
  }
  return 0n
}

const toIndex = (value: unknown): number | null => {
  const n = typeof value === "string" ? Number(value.replace(/,/g, "")) : value
  return typeof n === "number" && Number.isInteger(n) && n >= 0 ? n : null
}

/** Which side a vote is on and how much it moves. A pure abstain is on neither. */
function readVote(raw: unknown): { side: "aye" | "nay" | "none"; amount: bigint } {
  const v = (raw ?? {}) as Record<string, Record<string, unknown> | undefined>
  if (v.standard) {
    const byte = Number(v.standard.vote)
    return {
      side: Number.isFinite(byte) && (byte & 0x80) !== 0 ? "aye" : "nay",
      amount: toBigInt(v.standard.balance),
    }
  }
  const split = v.split ?? v.splitAbstain
  if (split) {
    const aye = toBigInt(split.aye)
    const nay = toBigInt(split.nay)
    const amount = aye + nay + toBigInt(split.abstain)
    return { side: aye === 0n && nay === 0n ? "none" : aye >= nay ? "aye" : "nay", amount }
  }
  return { side: "none", amount: 0n }
}

type VoteGroup = {
  firstBlock: number
  count: number
  aye: number
  nay: number
  large: number
  largest: bigint
}

/**
 * Turn the events of a block range into alert events. Votes and
 * withdrawals are grouped per referendum, so a busy referendum gives one
 * alert per tick. Also returns who voted on what, for following a
 * referendum at the first vote.
 */
export function collectChainEvents(
  network: string,
  decimals: number,
  records: readonly ChainRecord[],
): { drafts: EventDraft[]; voters: Map<number, Set<string>> } {
  const drafts: EventDraft[] = []
  const votes = new Map<number, VoteGroup>()
  const withdrawals = new Map<number, { firstBlock: number; count: number }>()
  const voters = new Map<number, Set<string>>()

  for (const r of records) {
    if (r.section === "referenda") {
      const index = toIndex(r.data.index)
      if (index === null) continue
      if (r.method === "Submitted") {
        drafts.push({
          kind: "newReferendum",
          index,
          payload: { track: toIndex(r.data.track) },
          block: r.block,
          dedupeKey: `${network}:new:${index}`,
        })
      }
      const status = STATUS_OF[r.method]
      if (status) {
        drafts.push({
          kind: "status",
          index,
          payload: { status },
          block: r.block,
          // A referendum can enter and leave the confirm period more than once.
          dedupeKey: `${network}:status:${index}:${status}:${r.block}`,
        })
      }
    } else if (r.section === "convictionVoting") {
      const index = toIndex(r.data.pollIndex)
      if (index === null) continue
      if (r.method === "Voted") {
        const { side, amount } = readVote(r.data.vote)
        const g = votes.get(index) ?? {
          firstBlock: r.block,
          count: 0,
          aye: 0,
          nay: 0,
          large: 0,
          largest: 0n,
        }
        g.count += 1
        if (side === "aye") g.aye += 1
        if (side === "nay") g.nay += 1
        if (isLargeVote(amount, decimals)) g.large += 1
        if (amount > g.largest) g.largest = amount
        votes.set(index, g)
        if (typeof r.data.who === "string") {
          try {
            const set = voters.get(index) ?? new Set<string>()
            set.add(publicKeyOf(r.data.who))
            voters.set(index, set)
          } catch {
            // not an address this runtime can decode: no auto-follow for it
          }
        }
      } else if (r.method === "VoteRemoved") {
        const g = withdrawals.get(index) ?? { firstBlock: r.block, count: 0 }
        g.count += 1
        withdrawals.set(index, g)
      }
    }
  }

  for (const [index, g] of votes) {
    drafts.push({
      kind: "votes",
      index,
      payload: {
        count: g.count,
        aye: g.aye,
        nay: g.nay,
        large: g.large,
        largest: g.largest.toString(),
      },
      block: g.firstBlock,
      // Keyed on the first vote's block: a tick that is run again over a
      // longer range does not report the same votes twice.
      dedupeKey: `${network}:votes:${index}:${g.firstBlock}`,
    })
  }
  for (const [index, g] of withdrawals) {
    drafts.push({
      kind: "withdrawals",
      index,
      payload: { count: g.count },
      block: g.firstBlock,
      dedupeKey: `${network}:withdrawals:${index}:${g.firstBlock}`,
    })
  }
  return { drafts, voters }
}

const WATCHED_SECTIONS = new Set(["referenda", "convictionVoting"])
const READ_CONCURRENCY = 8

/** The watched events of blocks `from`..`to` (inclusive), in block order. */
export async function readChainRecords(
  api: ApiPromise,
  from: number,
  to: number,
): Promise<ChainRecord[]> {
  const blocks: number[] = []
  for (let n = from; n <= to; n += 1) blocks.push(n)
  const perBlock = new Map<number, ChainRecord[]>()

  const readBlock = async (block: number) => {
    const hash = await api.rpc.chain.getBlockHash(block)
    const at = await api.at(hash)
    const events = (await at.query.system!.events!()) as unknown as Iterable<{
      event: {
        section: string
        method: string
        data: { names?: string[] | null; toJSON(): unknown } & ArrayLike<{ toJSON(): unknown }>
      }
    }>
    const out: ChainRecord[] = []
    for (const { event } of events) {
      if (!WATCHED_SECTIONS.has(event.section)) continue
      const names = event.data.names ?? []
      const data: Record<string, unknown> = {}
      names.forEach((name, i) => {
        data[name] = event.data[i]?.toJSON()
      })
      out.push({ block, section: event.section, method: event.method, data })
    }
    perBlock.set(block, out)
  }

  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(READ_CONCURRENCY, blocks.length) }, async () => {
      while (next < blocks.length) {
        const block = blocks[next]!
        next += 1
        await readBlock(block)
      }
    }),
  )
  return blocks.flatMap((b) => perBlock.get(b) ?? [])
}

/** Blocks in 24 hours at the relay chain's six-second block time. */
const BLOCKS_PER_DAY = 14_400

/**
 * Level check: followed referenda whose decision period ends within 24
 * hours. A referendum that is confirming has its own status alert, and one
 * that left the confirm period gets a fresh reminder (a new `since` would
 * be a new deciding phase; the key holds the phase's start).
 */
export async function deadlineDrafts(
  api: ApiPromise,
  network: string,
  head: number,
  indices: readonly number[],
): Promise<EventDraft[]> {
  const tracks = getTracks(api)
  const drafts: EventDraft[] = []
  for (const index of indices) {
    const referendum = await getReferendum(api, index).catch(() => null)
    if (!referendum || referendum.status.type !== "Ongoing") continue
    const deciding = referendum.status.deciding
    if (!deciding || deciding.confirming !== null) continue
    const track = findTrack(tracks, referendum.status.trackId)
    if (!track) continue
    const endsAtBlock = deciding.since + track.decisionPeriod
    const left = endsAtBlock - head
    if (left <= 0 || left > BLOCKS_PER_DAY) continue
    drafts.push({
      kind: "deadline",
      index,
      payload: { endsAtBlock, hoursLeft: Math.max(1, Math.round(left / (BLOCKS_PER_DAY / 24))) },
      block: head,
      dedupeKey: `${network}:deadline:${index}:${deciding.since}`,
    })
  }
  return drafts
}
