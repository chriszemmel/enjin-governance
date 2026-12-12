/**
 * The alert routes, end to end against a real database: the real route
 * handlers, guard, profile cookie, Telegram bot logic and SQL. Faked are
 * the browser's cookie jar, the wallet session, the Telegram API (fetch),
 * the push library and the chain.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import type * as NextServer from "next/server"
import { address, setupTestDb } from "@/test/pglite"

const env = vi.hoisted(() => ({
  NEXT_PUBLIC_ALERTS: "ON" as "ON" | "OFF",
  NEXT_PUBLIC_DEFAULT_NETWORK: "enjin-relay",
  NEXT_PUBLIC_APP_URL: "https://gov.test",
  TELEGRAM_BOT_TOKEN: "bot-token" as string | undefined,
  TELEGRAM_ALERTS_BOT_TOKEN: undefined as string | undefined,
  TELEGRAM_WEBHOOK_SECRET: "webhook-secret-0123456789" as string | undefined,
  CRON_SECRET: "cron-secret-0123456789" as string | undefined,
  LEGAL_CONTACT_EMAIL: "legal@gov.test",
}))
const io = vi.hoisted(() => ({
  /** The cookie jar of the browser that is asking. */
  jar: new Map<string, string>(),
  cookieOptions: [] as Record<string, unknown>[],
  user: null as { address: string } | null,
  telegram: [] as { method: string; body: Record<string, unknown> }[],
  pushed: [] as { endpoint: string; payload: Record<string, unknown> }[],
  after: [] as (() => Promise<void>)[],
}))

vi.mock("@/lib/env", () => ({ env }))
vi.mock("@/lib/db/client", () => import("@/test/pglite").then((m) => m.dbClientMock))
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (io.jar.has(name) ? { name, value: io.jar.get(name)! } : undefined),
    set: (c: { name: string; value: string }) => {
      io.cookieOptions.push(c)
      io.jar.set(c.name, c.value)
    },
    delete: (name: string) => void io.jar.delete(name),
  }),
}))
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof NextServer>()),
  after: (task: () => Promise<void>) => void io.after.push(task),
}))
vi.mock("@/lib/auth/current-user", () => ({ getCurrentUser: async () => io.user }))
vi.mock("@/lib/seo/proposal", () => ({ loadProposalSeo: async () => ({ title: "Fund the thing" }) }))
vi.mock("@/lib/chain/api", () => ({
  getApi: async () => {
    throw new Error("no chain in tests")
  },
}))
vi.mock("web-push", () => ({
  default: {
    generateVAPIDKeys: () => ({ publicKey: "vapid-public", privateKey: "vapid-private" }),
    sendNotification: async (sub: { endpoint: string }, payload: string) => {
      io.pushed.push({ endpoint: sub.endpoint, payload: JSON.parse(payload) })
    },
  },
}))

import { initializeWasm } from "@/lib/chain/ss58"
import { __resetRateLimitStore } from "@/lib/rate-limit"
import { ALERT_COOKIE } from "@/lib/alerts/profile"
import { DEFAULT_SETTINGS, KEY_MOMENTS, rulesOfPreset } from "@/lib/alerts/settings"
import type { ProfileView } from "@/lib/alerts/view"
import * as profileRoute from "@/app/api/notify/profile/route"
import * as followRoute from "@/app/api/notify/follow/route"
import * as inboxRoute from "@/app/api/notify/inbox/route"
import * as telegramRoute from "@/app/api/notify/telegram/route"
import * as pushRoute from "@/app/api/notify/push/route"
import { POST as pushTest } from "@/app/api/notify/push/test/route"
import { POST as pushReceipt } from "@/app/api/notify/push/receipt/route"
import { POST as webhook } from "@/app/api/telegram/webhook/route"
import * as cronRoute from "@/app/api/cron/watch/route"
import { GET as serviceWorker } from "@/app/sw.js/route"
import { insertEvent } from "@/lib/db/alerts"
import { routePending } from "@/lib/alerts/tick"
import { proxy } from "@/proxy"

const db = setupTestDb()
const count = async (table: string) =>
  Number((await db.sql.query(`SELECT COUNT(*) AS n FROM ${table}`))[0]!.n)

function req(path: string, method = "GET", body?: unknown, headers: Record<string, string> = {}) {
  return new NextRequest(`https://gov.test${path}`, {
    method,
    ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
    headers: {
      "content-type": "application/json",
      "x-forwarded-for": "203.0.113.7",
      "user-agent": "Mozilla/5.0 (Linux; Android 14) Chrome/126.0 Mobile Safari/537.36",
      ...headers,
    },
  })
}
type Json = { ok: boolean; profile: ProfileView; [k: string]: unknown }
const json = async (res: Response) => (await res.json()) as Json
const getProfile = async () => (await json(await profileRoute.GET(req("/api/notify/profile")))).profile

/** Run `fn` as another browser, then come back. */
async function asOtherBrowser<T>(fn: () => Promise<T>): Promise<T> {
  const mine = new Map(io.jar)
  io.jar.clear()
  try {
    return await fn()
  } finally {
    io.jar.clear()
    for (const [k, v] of mine) io.jar.set(k, v)
  }
}

const SUB = {
  endpoint: "https://fcm.googleapis.com/fcm/send/device-one-0123456789",
  keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) },
}
let updateId = 0
const telegramSays = (update: Record<string, unknown>, secret: string | null = env.TELEGRAM_WEBHOOK_SECRET!) =>
  webhook(
    req("/api/telegram/webhook", "POST", { update_id: (updateId += 1), ...update }, {
      ...(secret === null ? {} : { "x-telegram-bot-api-secret-token": secret }),
    }),
  )
const chat = { id: 4711, type: "private" }
const from = { first_name: "Example", last_name: "User", username: "example_user" }
const sentTexts = () => io.telegram.filter((t) => t.method === "sendMessage").map((t) => t.body.text)

beforeEach(async () => {
  await initializeWasm()
  Object.assign(env, {
    NEXT_PUBLIC_ALERTS: "ON",
    TELEGRAM_BOT_TOKEN: "bot-token",
    TELEGRAM_WEBHOOK_SECRET: "webhook-secret-0123456789",
    CRON_SECRET: "cron-secret-0123456789",
  })
  io.jar.clear()
  io.cookieOptions = []
  io.user = null
  io.telegram = []
  io.pushed = []
  io.after = []
  __resetRateLimitStore()
  vi.stubGlobal("fetch", async (url: string, init: { body: string }) => {
    const method = String(url).replace("https://api.telegram.org/botbot-token/", "")
    io.telegram.push({ method, body: JSON.parse(init.body) })
    return Response.json(method === "getMe" ? { ok: true, result: { username: "example_alerts_bot" } } : { ok: true })
  })
})
afterEach(() => vi.unstubAllGlobals())

describe("the switch", () => {
  it("with alerts off every route answers 503 and nothing is stored", async () => {
    env.NEXT_PUBLIC_ALERTS = "OFF"
    const calls = [
      profileRoute.GET(req("/api/notify/profile")),
      profileRoute.PUT(req("/api/notify/profile", "PUT", { settings: DEFAULT_SETTINGS })),
      followRoute.PUT(req("/api/notify/follow", "PUT", { index: 1, kinds: KEY_MOMENTS })),
      inboxRoute.GET(req("/api/notify/inbox")),
      telegramRoute.POST(req("/api/notify/telegram", "POST", { action: "start" })),
      pushRoute.POST(req("/api/notify/push", "POST", { subscription: SUB })),
      telegramSays({ message: { text: "/start", chat } }),
      cronRoute.GET(req("/api/cron/watch", "GET", undefined, { authorization: `Bearer ${env.CRON_SECRET}` })),
    ]
    for (const res of await Promise.all(calls)) expect(res.status).toBe(503)
    expect(await count("alert_profiles")).toBe(0)
    expect(io.jar.size).toBe(0)
  })

  it("serves a worker that removes itself when off, the alert worker when on", async () => {
    const on = await serviceWorker().text()
    expect(on).toContain("push")
    env.NEXT_PUBLIC_ALERTS = "OFF"
    const res = serviceWorker()
    const off = await res.text()
    expect(off).toContain("unregister")
    expect(off).not.toBe(on)
    expect(res.headers.get("cache-control")).toBe("no-store")
  })
})

describe("the profile and its cookie", () => {
  it("reading creates nothing; the first save creates the profile behind an HttpOnly cookie", async () => {
    const before = await getProfile()
    expect(before).toMatchObject({ exists: false, settings: DEFAULT_SETTINGS, wallet: null })
    expect(await count("alert_profiles")).toBe(0)

    const settings = { ...DEFAULT_SETTINGS, rules: rulesOfPreset("everything") }
    const res = await profileRoute.PUT(
      req("/api/notify/profile", "PUT", { settings, timeZone: "Europe/Berlin" }),
    )
    expect(res.headers.get("cache-control")).toBe("private, no-store")
    expect((await json(res)).profile).toMatchObject({ exists: true, settings, timeZone: "Europe/Berlin" })
    expect(io.cookieOptions).toMatchObject([
      { name: ALERT_COOKIE, httpOnly: true, sameSite: "lax", path: "/" },
    ])
    const secret = io.jar.get(ALERT_COOKIE)!
    expect(secret).toMatch(/^[0-9a-f]{64}$/)
    // The database has the secret's hash, never the secret.
    const [device] = await db.sql`SELECT token_hash, label FROM alert_devices`
    expect(device!.token_hash).not.toBe(secret)
    expect(device!.label).toBe("Chrome on Android")

    // A second save reuses the profile.
    await profileRoute.PUT(req("/api/notify/profile", "PUT", { settings: DEFAULT_SETTINGS }))
    expect(await count("alert_profiles")).toBe(1)
  })

  it("another browser, a guessed or a malformed cookie sees the defaults, not this profile", async () => {
    await followRoute.PUT(req("/api/notify/follow", "PUT", { index: 22, kinds: KEY_MOMENTS }))
    expect((await getProfile()).follows).toEqual([{ index: 22, kinds: KEY_MOMENTS, source: "button" }])

    for (const cookie of [undefined, "f".repeat(64), "'; DROP TABLE alert_profiles; --", ""]) {
      await asOtherBrowser(async () => {
        if (cookie !== undefined) io.jar.set(ALERT_COOKIE, cookie)
        expect(await getProfile()).toMatchObject({ exists: false, follows: [] })
      })
    }
    expect(await count("alert_profiles")).toBe(1)
  })

  it("refuses settings that are not settings", async () => {
    for (const body of [
      "not json",
      { settings: { rules: { status: { on: "yes" } } } },
      { settings: { ...DEFAULT_SETTINGS, quietHours: { on: true, start: "25:00", end: "07:00" } } },
      { wallet: "steal" },
    ]) {
      const res = await profileRoute.PUT(req("/api/notify/profile", "PUT", body))
      expect(res.status, JSON.stringify(body)).toBe(400)
    }
    expect(await count("alert_profiles")).toBe(0)
  })

  it("links only the wallet that is signed in", async () => {
    const res = await profileRoute.PUT(req("/api/notify/profile", "PUT", { wallet: "link" }))
    expect(res.status).toBe(401)
    expect((await getProfile()).wallet).toBeNull()

    io.user = { address: address(1) }
    // An address in the body is ignored: the schema has no such field.
    const linked = await profileRoute.PUT(
      req("/api/notify/profile", "PUT", { wallet: "link", address: address(2) }),
    )
    expect((await json(linked)).profile.wallet).toBe(address(1))

    await profileRoute.PUT(req("/api/notify/profile", "PUT", { wallet: "unlink" }))
    expect((await getProfile()).wallet).toBeNull()
  })

  it("a second browser that links the same wallet joins the first one's profile", async () => {
    io.user = { address: address(1) }
    await followRoute.PUT(req("/api/notify/follow", "PUT", { index: 22, kinds: KEY_MOMENTS }))
    await profileRoute.PUT(req("/api/notify/profile", "PUT", { wallet: "link" }))

    await asOtherBrowser(async () => {
      await followRoute.PUT(req("/api/notify/follow", "PUT", { index: 23, kinds: KEY_MOMENTS }))
      const res = await profileRoute.PUT(req("/api/notify/profile", "PUT", { wallet: "link" }))
      expect((await json(res)).profile.follows.map((f) => f.index)).toEqual([23, 22])
    })
    expect((await getProfile()).follows.map((f) => f.index)).toEqual([23, 22])
    expect(await count("alert_profiles")).toBe(1)
  })

  it("'Delete my alert data' removes everything and the cookie", async () => {
    await followRoute.PUT(req("/api/notify/follow", "PUT", { index: 22, kinds: KEY_MOMENTS }))
    await pushRoute.POST(req("/api/notify/push", "POST", { subscription: SUB }))
    const res = await profileRoute.DELETE(req("/api/notify/profile", "DELETE"))
    expect(res.status).toBe(200)
    expect(io.jar.has(ALERT_COOKIE)).toBe(false)
    for (const table of ["alert_profiles", "alert_devices", "alert_follows", "alert_push_subscriptions"]) {
      expect(await count(table), table).toBe(0)
    }
  })
})

describe("following a referendum", () => {
  it("the Alerts button follows, changes and stops", async () => {
    const put = (kinds: unknown, index: unknown = 22) =>
      followRoute.PUT(req("/api/notify/follow", "PUT", { index, kinds }))
    expect((await json(await put(KEY_MOMENTS))).profile.follows).toHaveLength(1)
    const all = { ...KEY_MOMENTS, votes: true }
    expect((await json(await put(all))).profile.follows[0]?.kinds).toEqual(all)
    expect((await json(await put(null))).profile.follows).toEqual([])

    for (const [kinds, index] of [
      [KEY_MOMENTS, -1],
      [KEY_MOMENTS, 1.5],
      [KEY_MOMENTS, "22"],
      [{ votes: "yes" }, 22],
    ]) {
      expect((await put(kinds, index)).status).toBe(400)
    }
  })

  it("stopping without a profile creates none", async () => {
    await followRoute.PUT(req("/api/notify/follow", "PUT", { index: 22, kinds: null }))
    expect(await count("alert_profiles")).toBe(0)
  })
})

describe("the bell", () => {
  it("shows this profile's alerts, counts the unread ones and marks them read", async () => {
    expect(await (await inboxRoute.GET(req("/api/notify/inbox"))).json()).toEqual({
      ok: true,
      items: [],
      unread: 0,
    })
    await followRoute.PUT(req("/api/notify/follow", "PUT", { index: 22, kinds: KEY_MOMENTS }))
    await insertEvent({
      network: "enjin-relay",
      kind: "status",
      index: 22,
      payload: { status: "approved" },
      block: 5,
      dedupeKey: "k1",
    })
    await routePending()

    const inbox = (await (await inboxRoute.GET(req("/api/notify/inbox"))).json()) as {
      unread: number
      items: Record<string, unknown>[]
    }
    expect(inbox.unread).toBe(1)
    expect(inbox.items).toMatchObject([
      {
        kind: "status",
        index: 22,
        title: "Referendum #22 was approved",
        body: "Fund the thing. The decision is final.",
        path: "/proposals/22?network=enjin-relay",
        read: false,
      },
    ])
    await asOtherBrowser(async () => {
      const other = (await (await inboxRoute.GET(req("/api/notify/inbox"))).json()) as { items: unknown[] }
      expect(other.items).toEqual([])
      await inboxRoute.POST(req("/api/notify/inbox", "POST"))
    })

    await inboxRoute.POST(req("/api/notify/inbox", "POST"))
    const after = (await (await inboxRoute.GET(req("/api/notify/inbox"))).json()) as { unread: number }
    expect(after.unread).toBe(0)
  })

  it("an open page runs a tick after the response when none ran lately", async () => {
    await inboxRoute.GET(req("/api/notify/inbox"))
    expect(io.after).toHaveLength(1)
    await io.after[0]!()
    // The tick ran: it took and released the cursor's lease.
    expect(await count("alert_cursors")).toBe(1)
  })
})

describe("push", () => {
  it("refuses an endpoint that is not a browser vendor's push service", async () => {
    for (const endpoint of [
      "https://attacker.example/push",
      "http://fcm.googleapis.com/fcm/send/x",
      "https://169.254.169.254/latest/meta-data",
      "https://fcm.googleapis.com.attacker.example/x",
    ]) {
      const res = await pushRoute.POST(
        req("/api/notify/push", "POST", { subscription: { ...SUB, endpoint } }),
      )
      expect(res.status, endpoint).toBe(400)
    }
    expect(await count("alert_push_subscriptions")).toBe(0)
    expect(await count("alert_profiles")).toBe(0)
  })

  it("registers a device and shows it without its keys or its full endpoint", async () => {
    const res = await pushRoute.POST(req("/api/notify/push", "POST", { subscription: SUB }))
    const body = await res.text()
    expect(res.status).toBe(200)
    expect(body).not.toContain(SUB.keys.auth)
    expect(body).not.toContain(SUB.keys.p256dh)
    expect(body).not.toContain(SUB.endpoint)
    expect(body).not.toContain("vapid-private")
    const { profile } = JSON.parse(body) as Json
    expect(profile.push.publicKey).toBe("vapid-public")
    expect(profile.push.devices).toMatchObject([
      { label: "Chrome on Android", verified: false, endpointTail: SUB.endpoint.slice(-16) },
    ])
  })

  it("says push works only after the device itself reported the test alert", async () => {
    const { id } = await json(await pushRoute.POST(req("/api/notify/push", "POST", { subscription: SUB })))
    const sent = await pushTest(req("/api/notify/push/test", "POST", { id }))
    expect(await sent.json()).toMatchObject({ ok: true, accepted: true })
    expect(io.pushed).toMatchObject([{ endpoint: SUB.endpoint, payload: { title: "Test alert", tag: "test" } }])
    expect((await getProfile()).push.devices[0]?.verified).toBe(false)

    const receipt = io.pushed[0]!.payload.receipt as string
    const report = (value: string) =>
      // The worker has no cookie; the token alone is the proof.
      asOtherBrowser(async () =>
        (await pushReceipt(req("/api/notify/push/receipt", "POST", { receipt: value }))).json(),
      )
    expect(await report("0".repeat(64))).toMatchObject({ arrived: false })
    expect((await getProfile()).push.devices[0]?.verified).toBe(false)
    expect(await report(receipt)).toMatchObject({ arrived: true })
    expect(await report(receipt)).toMatchObject({ arrived: false })
    expect((await getProfile()).push.devices[0]?.verified).toBe(true)
  })

  it("another browser cannot test or remove this profile's device", async () => {
    const { id } = await json(await pushRoute.POST(req("/api/notify/push", "POST", { subscription: SUB })))
    await asOtherBrowser(async () => {
      await followRoute.PUT(req("/api/notify/follow", "PUT", { index: 1, kinds: KEY_MOMENTS }))
      expect((await pushTest(req("/api/notify/push/test", "POST", { id }))).status).toBe(404)
      await pushRoute.DELETE(req("/api/notify/push", "DELETE", { id }))
    })
    expect(io.pushed).toEqual([])
    expect((await getProfile()).push.devices).toHaveLength(1)

    await pushRoute.DELETE(req("/api/notify/push", "DELETE", { id }))
    expect((await getProfile()).push.devices).toEqual([])
  })
})

describe("POST /api/telegram/webhook", () => {
  it("answers only to Telegram's secret header", async () => {
    for (const secret of [null, "", "wrong", `${env.TELEGRAM_WEBHOOK_SECRET}x`]) {
      const res = await telegramSays({ message: { text: "/help", chat } }, secret)
      expect(res.status, String(secret)).toBe(401)
    }
    expect(io.telegram).toEqual([])
    expect(await count("alert_telegram_updates")).toBe(0)

    expect((await telegramSays({ message: { text: "/help", chat } })).status).toBe(200)
    expect(io.telegram).toHaveLength(1)
  })

  it("is closed while no webhook secret is configured", async () => {
    env.TELEGRAM_WEBHOOK_SECRET = undefined
    expect((await telegramSays({ message: { text: "/help", chat } }, "")).status).toBe(503)
    expect((await telegramSays({ message: { text: "/help", chat } }, "undefined")).status).toBe(503)
  })

  it("handles an update once, ignores groups and answers 200 to junk", async () => {
    const update = { update_id: 900, message: { text: "/help", chat } }
    const headers = { "x-telegram-bot-api-secret-token": env.TELEGRAM_WEBHOOK_SECRET! }
    await webhook(req("/api/telegram/webhook", "POST", update, headers))
    await webhook(req("/api/telegram/webhook", "POST", update, headers))
    expect(io.telegram).toHaveLength(1)

    await telegramSays({ message: { text: "/help", chat: { id: -100, type: "supergroup" } } })
    expect(io.telegram).toHaveLength(1)
    expect((await webhook(req("/api/telegram/webhook", "POST", "not json", headers))).status).toBe(200)
  })

  it("tells an unlinked chat how to connect and changes nothing for it", async () => {
    for (const text of ["/start", "/stop", "/status", "/settings"]) {
      await telegramSays({ message: { text, chat } })
    }
    expect(new Set(sentTexts()).size).toBe(1)
    expect(sentTexts()[0]).toContain("not connected yet")
    await telegramSays({
      callback_query: { id: "q", data: "set:votes", from, message: { message_id: 1, chat } },
    })
    expect(await count("alert_profiles")).toBe(0)
  })
})

describe("connecting Telegram", () => {
  const start = async () => {
    const res = await telegramRoute.POST(req("/api/notify/telegram", "POST", { action: "start" }))
    const body = await json(res)
    return { res, body, code: new URL(String(body.link)).searchParams.get("start")! }
  }
  const answer = (action: string) =>
    telegramRoute.POST(req("/api/notify/telegram", "POST", { action }))
  const tapLink = (code: string, who = chat) =>
    telegramSays({ callback_query: { id: "q", data: `link:${code}`, from, message: { message_id: 1, chat: who } } })

  it("links a chat only after a tap in the chat and a yes on the website", async () => {
    const { body, code } = await start()
    expect(body.link).toBe(`https://t.me/example_alerts_bot?start=${code}`)
    expect(body.profile.telegram).toEqual({ state: "waiting" })
    // The database has the code's hash only.
    const [stored] = await db.sql`SELECT code_hash FROM alert_link_codes`
    expect(stored!.code_hash).not.toContain(code)

    await telegramSays({ message: { text: `/start ${code}`, chat, from } })
    expect(io.telegram.at(-1)?.body.reply_markup).toEqual({
      inline_keyboard: [[{ text: "Link this chat", callback_data: `link:${code}` }]],
    })
    // Opening the link alone links nothing.
    expect((await getProfile()).telegram).toEqual({ state: "waiting" })

    await tapLink(code)
    expect((await getProfile()).telegram).toEqual({
      state: "confirm",
      name: "Example User",
      username: "example_user",
    })
    expect(await count("alert_telegram")).toBe(0)

    const confirmed = await json(await answer("confirm"))
    expect(confirmed.profile.telegram).toMatchObject({ state: "linked", name: "Example User" })
    expect(sentTexts().at(-1)).toContain("Linked.")
    expect(io.telegram.at(-1)?.body.chat_id).toBe("4711")

    // The code is spent.
    expect((await answer("confirm")).status).toBe(409)
    await tapLink(code, { id: 666, type: "private" })
    expect(sentTexts().at(-1)).toContain("expired or was already used")
  })

  it("'That is not me' drops the request", async () => {
    const { code } = await start()
    await tapLink(code)
    expect((await json(await answer("reject"))).profile.telegram).toEqual({ state: "off" })
    expect((await answer("confirm")).status).toBe(409)
    expect(await count("alert_telegram")).toBe(0)
  })

  it("someone else's browser cannot answer the request, and a wrong code opens nothing", async () => {
    const { code } = await start()
    await tapLink(code)
    await asOtherBrowser(async () => {
      expect((await answer("confirm")).status).toBe(400)
      await followRoute.PUT(req("/api/notify/follow", "PUT", { index: 1, kinds: KEY_MOMENTS }))
      expect((await answer("confirm")).status).toBe(409)
    })
    expect(await count("alert_telegram")).toBe(0)

    await telegramSays({ message: { text: "/start AAAAAAAAAAAAAAAAAAAAAA", chat } })
    expect(sentTexts().at(-1)).toContain("expired or was already used")
    await telegramSays({ message: { text: "/start x'; DROP TABLE alert_link_codes;--", chat } })
    expect(sentTexts().at(-1)).toContain("expired or was already used")
  })

  it("limits how many link codes one address can ask for", async () => {
    for (let i = 0; i < 6; i += 1) expect((await start()).res.status).toBe(200)
    const res = await telegramRoute.POST(req("/api/notify/telegram", "POST", { action: "start" }))
    expect(res.status).toBe(429)
    expect(res.headers.get("retry-after")).toMatch(/^\d+$/)
  })

  it("the linked chat pauses, resumes and changes its own profile's switches only", async () => {
    const { code } = await start()
    await tapLink(code)
    await answer("confirm")

    await telegramSays({ message: { text: "/stop", chat } })
    expect((await getProfile()).telegram).toMatchObject({ state: "paused" })
    await telegramSays({ message: { text: "/start", chat } })
    expect((await getProfile()).telegram).toMatchObject({ state: "linked" })

    expect((await getProfile()).settings.rules.votes).toEqual({ on: true, push: false, telegram: false })
    await telegramSays({
      callback_query: { id: "q", data: "set:votes", from, message: { message_id: 9, chat } },
    })
    expect((await getProfile()).settings.rules.votes).toEqual({ on: true, push: false, telegram: true })
    expect(io.telegram.at(-1)?.method).toBe("editMessageText")
    // Only the five offered switches exist; anything else is ignored.
    await telegramSays({
      callback_query: { id: "q", data: "set:anyStatus", from, message: { message_id: 9, chat } },
    })
    expect((await getProfile()).settings.rules.anyStatus.telegram).toBe(false)

    const gone = await json(await telegramRoute.DELETE(req("/api/notify/telegram", "DELETE")))
    expect(gone.profile.telegram).toEqual({ state: "off" })
  })

  it("is unavailable without a bot token", async () => {
    env.TELEGRAM_BOT_TOKEN = undefined
    expect((await answer("start")).status).toBe(503)
    expect((await getProfile()).telegram).toEqual({ state: "unavailable" })
  })
})

describe("/api/cron/watch", () => {
  const call = (authorization?: string) =>
    cronRoute.GET(req("/api/cron/watch", "GET", undefined, authorization ? { authorization } : {}))

  it("runs only with the cron secret as bearer", async () => {
    for (const auth of [undefined, "Bearer wrong", env.CRON_SECRET, `Bearer ${env.CRON_SECRET}x`, "Bearer "]) {
      expect((await call(auth)).status, String(auth)).toBe(401)
    }
    expect(await count("alert_cursors")).toBe(0)

    const res = await call(`Bearer ${env.CRON_SECRET}`)
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ ok: true, ran: false, deliveries: 0, sent: 0 })
  })

  it("is closed while no secret is configured, so an empty bearer never matches", async () => {
    env.CRON_SECRET = undefined
    expect((await call("Bearer undefined")).status).toBe(503)
    expect((await call("Bearer ")).status).toBe(503)
  })
})

describe("proxy() and the machines that call in", () => {
  const passes = (res: Response) => res.headers.get("x-middleware-next") === "1"
  const through = (path: string, method = "GET") =>
    proxy(new NextRequest(`https://gov.test${path}`, { method, headers: { host: "gov.test" } }))

  beforeEach(() => {
    vi.stubEnv("SITE_PASSWORD_STATUS", "ON")
    vi.stubEnv("SITE_PASSWORD", "correct horse battery staple")
  })
  afterEach(() => vi.unstubAllEnvs())

  it("lets the worker, the icons, the cron call, Telegram and the receipt past the password gate", async () => {
    for (const [path, method] of [
      ["/sw.js", "GET"],
      ["/icons/icon-192.png", "GET"],
      ["/api/cron/watch", "GET"],
      ["/api/telegram/webhook", "POST"],
      ["/api/notify/push/receipt", "POST"],
    ] as const) {
      expect(passes(await through(path, method)), path).toBe(true)
    }
  })

  it("keeps everything else about alerts behind the gate", async () => {
    for (const path of [
      "/api/notify/profile",
      "/api/notify/inbox",
      "/api/notify/push",
      "/api/notify/push/receipt/x",
      "/api/cron/watchx",
      "/api/telegram/webhook/../../notify/profile",
      "/account/notifications",
      "/install",
      "/sw.js.map",
    ]) {
      expect(passes(await through(path)), path).toBe(false)
    }
  })
})
