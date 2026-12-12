/**
 * What the detector records and what a profile gets for it.
 *
 * `routeEvent` is the one place that decides who hears about what: the
 * switches in Settings, the per-referendum follow, the vote mode and which
 * channels are connected. `quietUntil` holds push and Telegram back at
 * night. Pure, so the rules are tested without a database.
 */

import {
  LARGE_VOTE_TOKENS,
  type AlertRule,
  type AlertSettings,
  type FollowKinds,
} from "./settings"

export type StatusName =
  | "deciding"
  | "confirming"
  | "confirmAborted"
  | "approved"
  | "rejected"
  | "timedOut"
  | "cancelled"
  | "killed"


export type AlertEvent =
  | { kind: "newReferendum"; index: number; payload: { track: number | null } }
  | { kind: "status"; index: number; payload: { status: StatusName } }
  | { kind: "deadline"; index: number; payload: { endsAtBlock: number; hoursLeft: number } }
  | {
      kind: "votes"
      index: number
      /** `large`: how many of them moved LARGE_VOTE_TOKENS or more. */
      payload: { count: number; aye: number; nay: number; large: number; largest: string }
    }
  | { kind: "withdrawals"; index: number; payload: { count: number } }
  | { kind: "comments"; index: number; payload: { count: number } }

type StoredEventKind = AlertEvent["kind"]
type Channel = "bell" | "push" | "telegram"

/** Push and Telegram send at most this many vote, withdrawal and comment alerts a day. */
export const DAILY_LIMIT = 40
export const LIMITED_KINDS: readonly StoredEventKind[] = ["votes", "withdrawals", "comments"]

export type Recipient = {
  settings: AlertSettings
  /** The profile's switches for this referendum, null when not followed. */
  follow: FollowKinds | null
  hasPush: boolean
  /** A linked chat that is neither paused nor blocked. */
  hasTelegram: boolean
}

function ruleFor(event: AlertEvent, r: Recipient): AlertRule | null {
  const { rules } = r.settings
  switch (event.kind) {
    case "newReferendum":
      return rules.newReferendum.on ? rules.newReferendum : null
    case "status":
      // A followed referendum uses its own row; everyone else only hears
      // about it with "any status change" on.
      if (r.follow?.status && rules.status.on) return rules.status
      return rules.anyStatus.on ? rules.anyStatus : null
    case "votes":
      if (!r.follow?.votes || !rules.votes.on) return null
      if (r.settings.voteMode === "large" && event.payload.large === 0) return null
      return rules.votes
    default:
      return r.follow?.[event.kind] && rules[event.kind].on ? rules[event.kind] : null
  }
}

/** The channels this event reaches for this profile; empty when it is not wanted. */
export function routeEvent(event: AlertEvent, r: Recipient): Channel[] {
  const rule = ruleFor(event, r)
  if (!rule) return []
  const channels: Channel[] = ["bell"]
  if (rule.push && r.hasPush) channels.push("push")
  if (rule.telegram && r.hasTelegram) channels.push("telegram")
  return channels
}

const minutesOf = (clock: string): number => {
  const [h, m] = clock.split(":").map(Number)
  return (h ?? 0) * 60 + (m ?? 0)
}

/** Minutes since midnight in `timeZone` at `now`. */
function localMinutes(now: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now)
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0)
  return get("hour") * 60 + get("minute")
}

/**
 * When quiet hours end if `now` falls inside them, else null. The window
 * may cross midnight (22:00 to 07:00). An empty window (start = end) is
 * never quiet.
 */
export function quietUntil(
  now: Date,
  timeZone: string,
  quiet: AlertSettings["quietHours"],
): Date | null {
  if (!quiet.on) return null
  const start = minutesOf(quiet.start)
  const end = minutesOf(quiet.end)
  if (start === end) return null
  const at = localMinutes(now, timeZone)
  const inside = start < end ? at >= start && at < end : at >= start || at < end
  if (!inside) return null
  const wait = (end - at + 1440) % 1440
  const until = new Date(now.getTime() + wait * 60_000)
  until.setSeconds(0, 0)
  return until
}

/** Whether a single vote of `planck` counts as large on a chain with `decimals`. */
export function isLargeVote(planck: bigint, decimals: number): boolean {
  return planck >= BigInt(LARGE_VOTE_TOKENS) * 10n ** BigInt(decimals)
}
