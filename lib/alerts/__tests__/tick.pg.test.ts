/**
 * Routing and delivery against a real database: the real tick, settings,
 * texts and SQL. Only the three ways out are faked: the Telegram API
 * (fetch), the push sender and the proposal title lookup.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { setupTestDb } from "@/test/pglite"

const env = vi.hoisted(() => ({
  NEXT_PUBLIC_ALERTS: "ON",
  NEXT_PUBLIC_DEFAULT_NETWORK: "enjin-relay",
  NEXT_PUBLIC_APP_URL: "https://gov.test",
  TELEGRAM_BOT_TOKEN: "bot-token",
  TELEGRAM_ALERTS_BOT_TOKEN: undefined as string | undefined,
  LEGAL_CONTACT_EMAIL: "legal@gov.test",
}))
const io = vi.hoisted(() => ({
  telegramStatus: 200,
  telegram: [] as { chat_id: string; text: string; reply_markup?: unknown }[],
  pushOutcome: "sent" as "sent" | "gone" | "failed",
  pushes: [] as { device: string; payload: Record<string, unknown> }[],
}))

vi.mock("@/lib/env", () => ({ env }))
vi.mock("@/lib/db/client", () => import("@/test/pglite").then((m) => m.dbClientMock))
vi.mock("@/lib/seo/proposal", () => ({
  loadProposalSeo: async (_network: string, index: number) => ({ title: `Proposal ${index}` }),
}))
vi.mock("@/lib/chain/api", () => ({
  getApi: async () => {
    throw new Error("no chain in tests")
  },
}))
vi.mock("@/lib/alerts/push", () => ({
  sendPush: async (device: { label: string }, payload: Record<string, unknown>) => {
    io.pushes.push({ device: device.label, payload })
    return io.pushOutcome
  },
}))

import {
  claimLinkCode,
  confirmLink,
  createLinkCode,
  createProfile,
  getTelegram,
  insertEvent,
  listInbox,
  saveProfileSettings,
  savePush,
  upsertFollow,
} from "@/lib/db/alerts"
import { DEFAULT_SETTINGS, rulesOfPreset, type AlertSettings } from "@/lib/alerts/settings"
import { deliverDue, routePending, runTick, tickIsDue } from "@/lib/alerts/tick"

const db = setupTestDb()
const NET = "enjin-relay"
const EVERYTHING: AlertSettings = {
  ...DEFAULT_SETTINGS,
  rules: rulesOfPreset("everything"),
  quietHours: { ...DEFAULT_SETTINGS.quietHours, on: false },
}
const ALL_KINDS = { status: true, deadline: true, votes: true, withdrawals: true, comments: true }

let seq = 0
const event = (kind: string, index: number, payload: unknown) =>
  insertEvent({ network: NET, kind, index, payload, block: 1, dedupeKey: `k${(seq += 1)}` })
const approved = (index = 22) => event("status", index, { status: "approved" })
const votes = (index = 22) =>
  event("votes", index, { count: 1, aye: 1, nay: 0, large: 0, largest: "0" })

async function profile(o: { settings?: AlertSettings; telegram?: string; push?: boolean; follow?: number } = {}) {
  const p = await createProfile("UTC")
  await saveProfileSettings(p.id, o.settings ?? EVERYTHING, "UTC")
  if (o.telegram) {
    await createLinkCode({ profileId: p.id, codeHash: `c${o.telegram}`, expiresAt: new Date(Date.now() + 60_000) })
    await claimLinkCode({ codeHash: `c${o.telegram}`, chatId: o.telegram, name: "Example User", username: null })
    await confirmLink(p.id)
  }
  if (o.push) {
    await savePush({
      profileId: p.id,
      endpoint: `https://fcm.googleapis.com/fcm/send/${p.id}`,
      p256dh: "p",
      auth: "a",
      label: "Chrome on Android",
    })
  }
  if (o.follow != null) {
    await upsertFollow({ profileId: p.id, network: NET, index: o.follow, kinds: ALL_KINDS, source: "button" })
  }
  return p
}
const deliveries = (profileId: string) =>
  db.sql`
    SELECT d.channel, d.status, d.error, d.attempts, d.not_before, e.kind
      FROM alert_deliveries d JOIN alert_events e ON e.id = d.event_id
     WHERE d.profile_id = ${profileId} ORDER BY d.id
  ` as Promise<{ channel: string; status: string; error: string | null; attempts: number; not_before: Date; kind: string }[]>

beforeEach(() => {
  io.telegramStatus = 200
  io.telegram = []
  io.pushOutcome = "sent"
  io.pushes = []
  vi.stubGlobal("fetch", async (url: string, init: { body: string }) => {
    expect(url).toBe("https://api.telegram.org/botbot-token/sendMessage")
    io.telegram.push(JSON.parse(init.body))
    return new Response("{}", { status: io.telegramStatus })
  })
})
afterEach(() => vi.unstubAllGlobals())

describe("routePending", () => {
  it("writes one delivery per channel for a follower and none for a stranger, once", async () => {
    const follower = await profile({ telegram: "100", push: true, follow: 22 })
    const stranger = await profile({ settings: DEFAULT_SETTINGS, telegram: "200" })
    await approved()

    expect(await routePending()).toBe(3)
    expect((await deliveries(follower.id)).map((d) => [d.channel, d.status])).toEqual([
      ["bell", "sent"],
      ["push", "pending"],
      ["telegram", "pending"],
    ])
    expect(await deliveries(stranger.id)).toEqual([])
    // The event is routed; a second pass has nothing to do.
    expect(await routePending()).toBe(0)
  })

  it("holds push and Telegram until quiet hours end, never the bell", async () => {
    const p = await profile({
      settings: { ...EVERYTHING, quietHours: { on: true, start: "22:00", end: "07:00" } },
      telegram: "100",
      follow: 22,
    })
    await approved()
    await routePending(new Date("2099-01-01T23:30:00Z"))
    const rows = await deliveries(p.id)
    expect(rows.find((d) => d.channel === "telegram")?.not_before.toISOString()).toBe("2099-01-02T07:00:00.000Z")
    expect(await listInbox(p.id, 10)).toHaveLength(1)

    expect(await deliverDue()).toBe(0)
    expect(io.telegram).toEqual([])
  })
})

describe("deliverDue", () => {
  it("sends each alert with the proposal's title and a button that opens it", async () => {
    await profile({ telegram: "100", push: true, follow: 22 })
    await approved()
    await routePending()
    expect(await deliverDue()).toBe(2)

    expect(io.telegram).toEqual([
      {
        chat_id: "100",
        text: "Referendum #22 was approved\nProposal 22. The decision is final.",
        disable_web_page_preview: true,
        reply_markup: {
          inline_keyboard: [[{ text: "Open", url: "https://gov.test/proposals/22?network=enjin-relay" }]],
        },
      },
    ])
    expect(io.pushes).toMatchObject([
      {
        device: "Chrome on Android",
        payload: {
          title: "Referendum #22 was approved",
          path: "/proposals/22?network=enjin-relay",
          tag: "status-22",
          badge: 1,
        },
      },
    ])
    // Nothing is sent twice.
    expect(await deliverDue()).toBe(0)
    expect(io.telegram).toHaveLength(1)
  })

  it("shows a generic text on the lock screen when asked to", async () => {
    await profile({ settings: { ...EVERYTHING, genericLockScreen: true }, push: true, follow: 22 })
    await approved()
    await routePending()
    await deliverDue()
    expect(JSON.stringify(io.pushes[0]?.payload)).not.toContain("approved")
    expect(io.pushes[0]?.payload.path).toBe("/proposals/22?network=enjin-relay")
  })

  it("puts more than three due alerts into one summary", async () => {
    const p = await profile({ telegram: "100", follow: 22 })
    for (let i = 0; i < 5; i += 1) await approved()
    await routePending()
    expect(await deliverDue()).toBe(5)
    expect(io.telegram).toHaveLength(1)
    expect(io.telegram[0]?.text).toContain("5 alerts while you were away")
    expect((await deliveries(p.id)).filter((d) => d.channel === "telegram" && d.status === "sent")).toHaveLength(5)
  })

  it("stops busy kinds at the daily limit, but a decision still gets through", async () => {
    const p = await profile({ telegram: "100", follow: 22 })
    for (let i = 0; i < 45; i += 1) await votes()
    await approved()
    await routePending()
    await deliverDue()

    const rows = (await deliveries(p.id)).filter((d) => d.channel === "telegram")
    expect(rows.filter((d) => d.kind === "votes" && d.status === "sent")).toHaveLength(40)
    expect(rows.filter((d) => d.error === "daily_limit")).toHaveLength(5)
    expect(rows.find((d) => d.kind === "status")?.status).toBe("sent")
    // All 46 are in the bell.
    expect(await listInbox(p.id, 100)).toHaveLength(46)

    await votes()
    await routePending()
    expect(await deliverDue()).toBe(0)
  })

  it("tries a failed send again after five minutes and gives up after three attempts", async () => {
    const p = await profile({ telegram: "100", follow: 22 })
    await approved()
    await routePending()
    io.telegramStatus = 500

    expect(await deliverDue()).toBe(0)
    let [row] = (await deliveries(p.id)).filter((d) => d.channel === "telegram")
    expect(row).toMatchObject({ status: "pending", attempts: 1, error: "telegram_failed" })
    const wait = row!.not_before.getTime() - Date.now()
    expect(wait).toBeGreaterThan(4 * 60_000)
    expect(wait).toBeLessThanOrEqual(5 * 60_000)

    for (let i = 0; i < 2; i += 1) {
      await db.sql`UPDATE alert_deliveries SET not_before = NOW() WHERE status = 'pending'`
      await deliverDue()
    }
    ;[row] = (await deliveries(p.id)).filter((d) => d.channel === "telegram")
    expect(row).toMatchObject({ status: "failed", attempts: 3 })
    expect(io.telegram).toHaveLength(3)
  })

  it("marks the chat blocked when Telegram says the bot was blocked, and stops sending there", async () => {
    const p = await profile({ telegram: "100", follow: 22 })
    await approved()
    await routePending()
    io.telegramStatus = 403
    await deliverDue()
    expect((await getTelegram(p.id))?.blocked).toBe(true)

    await approved()
    await routePending()
    expect((await deliveries(p.id)).filter((d) => d.channel === "telegram")).toHaveLength(1)
  })

  it("gives up on push when every device is gone", async () => {
    const p = await profile({ push: true, follow: 22 })
    await approved()
    await routePending()
    io.pushOutcome = "gone"
    expect(await deliverDue()).toBe(0)
    expect((await deliveries(p.id)).find((d) => d.channel === "push")).toMatchObject({
      status: "failed",
      error: "gone",
    })
  })
})

describe("runTick", () => {
  it("still routes and delivers when the chain cannot be read, and frees the lease", async () => {
    await profile({ telegram: "100", follow: 22 })
    await approved()
    expect(await tickIsDue()).toBe(true)
    expect(await runTick()).toMatchObject({ ran: false, deliveries: 2, sent: 1 })
    const [cursor] = await db.sql`SELECT lease_until, last_ok_at FROM alert_cursors WHERE source = 'blocks'`
    expect(cursor).toMatchObject({ lease_until: null, last_ok_at: null })
    expect(await tickIsDue()).toBe(true)
  })
})
