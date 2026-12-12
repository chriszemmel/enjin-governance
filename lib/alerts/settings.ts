/**
 * The switches of Account > Notifications and of the Alerts button on a
 * referendum, as stored (JSONB) and as sent between page and server.
 *
 * Two layers. Settings decide where each kind of alert goes: the bell in
 * the page always gets an alert that is on, push and Telegram are extra.
 * A follow decides which events of one referendum apply at all.
 *
 * Pure: no I/O, importable from the browser, the server and the tests.
 */

import { z } from "zod"

/** Alerts about the whole platform; no follow needed. */
export const PLATFORM_KINDS = ["newReferendum", "anyStatus"] as const
/** Alerts about a referendum the profile follows. */
export const FOLLOW_KINDS = ["status", "deadline", "votes", "withdrawals", "comments"] as const
export const ALERT_KINDS = [...PLATFORM_KINDS, ...FOLLOW_KINDS] as const

export type FollowKind = (typeof FOLLOW_KINDS)[number]
export type AlertKind = (typeof ALERT_KINDS)[number]

/** Where one kind of alert goes. `on` is the bell; the others add to it. */
export type AlertRule = { on: boolean; push: boolean; telegram: boolean }

export type VoteMode = "all" | "large"

/** "Only 10,000 ENJ or more": the threshold of the second vote mode, in whole tokens. */
export const LARGE_VOTE_TOKENS = 10_000

export type AlertSettings = {
  rules: Record<AlertKind, AlertRule>
  voteMode: VoteMode
  quietHours: { on: boolean; start: string; end: string }
  /** Push shows "Referendum update" only; the details stay in the app. */
  genericLockScreen: boolean
  /** With a linked wallet: follow a referendum at the first vote. */
  followVoted: boolean
  /** With a linked wallet: follow referenda this wallet submitted. */
  followOwn: boolean
}

export type FollowKinds = Record<FollowKind, boolean>

const rule = (on: boolean, push = false, telegram = false): AlertRule => ({ on, push, telegram })

/**
 * Essentials: decisions and deadlines reach every channel that is on,
 * the busy kinds stay in the bell, and "any status change" is off.
 */
export const ESSENTIALS_RULES: Record<AlertKind, AlertRule> = {
  newReferendum: rule(true),
  anyStatus: rule(false),
  status: rule(true, true, true),
  deadline: rule(true, true, true),
  votes: rule(true),
  withdrawals: rule(true),
  comments: rule(true),
}

const EVERYTHING_RULES = Object.fromEntries(
  ALERT_KINDS.map((k) => [k, rule(true, true, true)]),
) as Record<AlertKind, AlertRule>

export const DEFAULT_SETTINGS: AlertSettings = {
  rules: ESSENTIALS_RULES,
  voteMode: "all",
  quietHours: { on: true, start: "22:00", end: "07:00" },
  genericLockScreen: false,
  followVoted: true,
  followOwn: true,
}

/** Key moments: what the Alerts button switches on with one tap. */
export const KEY_MOMENTS: FollowKinds = {
  status: true,
  deadline: true,
  votes: false,
  withdrawals: false,
  comments: false,
}

type Preset = "essentials" | "everything" | "custom"

const sameRules = (a: Record<AlertKind, AlertRule>, b: Record<AlertKind, AlertRule>) =>
  ALERT_KINDS.every(
    (k) => a[k].on === b[k].on && a[k].push === b[k].push && a[k].telegram === b[k].telegram,
  )

export function presetOf(settings: AlertSettings): Preset {
  if (sameRules(settings.rules, ESSENTIALS_RULES)) return "essentials"
  if (sameRules(settings.rules, EVERYTHING_RULES)) return "everything"
  return "custom"
}

export function rulesOfPreset(preset: Exclude<Preset, "custom">): Record<AlertKind, AlertRule> {
  return structuredClone(preset === "essentials" ? ESSENTIALS_RULES : EVERYTHING_RULES)
}

/** How many of a referendum's events are on: the "Alerts: 2 on" label. */
export function followCount(kinds: FollowKinds | null): number {
  return kinds ? FOLLOW_KINDS.filter((k) => kinds[k]).length : 0
}

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const ruleSchema = z.object({ on: z.boolean(), push: z.boolean(), telegram: z.boolean() })

export const settingsSchema = z.object({
  rules: z.object(
    Object.fromEntries(ALERT_KINDS.map((k) => [k, ruleSchema])) as Record<
      AlertKind,
      typeof ruleSchema
    >,
  ),
  voteMode: z.enum(["all", "large"]),
  quietHours: z.object({ on: z.boolean(), start: clock, end: clock }),
  genericLockScreen: z.boolean(),
  followVoted: z.boolean(),
  followOwn: z.boolean(),
})

export const followKindsSchema = z.object(
  Object.fromEntries(FOLLOW_KINDS.map((k) => [k, z.boolean()])) as Record<
    FollowKind,
    z.ZodBoolean
  >,
)

/**
 * Stored settings as the current shape. A row written before a kind or a
 * switch existed keeps what it has and takes the default for the rest, so
 * adding a switch never needs a migration.
 */
export function readSettings(stored: unknown): AlertSettings {
  const raw = (stored && typeof stored === "object" ? stored : {}) as Record<string, unknown>
  const storedRules = (raw.rules && typeof raw.rules === "object" ? raw.rules : {}) as Record<
    string,
    unknown
  >
  const merged = {
    ...DEFAULT_SETTINGS,
    ...raw,
    rules: Object.fromEntries(
      ALERT_KINDS.map((k) => [k, { ...DEFAULT_SETTINGS.rules[k], ...(storedRules[k] as object) }]),
    ),
    quietHours: { ...DEFAULT_SETTINGS.quietHours, ...(raw.quietHours as object) },
  }
  const parsed = settingsSchema.safeParse(merged)
  return parsed.success ? parsed.data : structuredClone(DEFAULT_SETTINGS)
}

export function readFollowKinds(stored: unknown): FollowKinds {
  const parsed = followKindsSchema.safeParse({ ...KEY_MOMENTS, ...(stored as object) })
  return parsed.success ? parsed.data : { ...KEY_MOMENTS }
}

/** An IANA time zone this runtime knows, or UTC. */
export function safeTimeZone(zone: unknown): string {
  if (typeof zone !== "string" || zone.length > 64) return "UTC"
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone })
    return zone
  } catch {
    return "UTC"
  }
}
