import { describe, expect, it, vi } from "vitest"
import { setupTestDb } from "@/test/pglite"

vi.mock("@/lib/db/client", () => import("@/test/pglite").then((m) => m.dbClientMock))

import {
  acquireCursor,
  arrivePushTest,
  claimLinkCode,
  confirmLink,
  countUnread,
  createLinkCode,
  createProfile,
  createPushTest,
  deleteProfile,
  followIfAbsent,
  getLinkCode,
  getProfileByChat,
  getProfileByDevice,
  getTelegram,
  insertDelivery,
  insertDevice,
  insertEvent,
  isLinkCodeOpen,
  lastTickAt,
  linkWallet,
  listDeadlineFollowed,
  listFollows,
  listInbox,
  listPush,
  listRecipients,
  markInboxRead,
  markUpdateSeen,
  putKeyIfAbsent,
  releaseCursor,
  savePush,
  setTelegramPaused,
  upsertFollow,
} from "@/lib/db/alerts"

const db = setupTestDb()
const NET = "enjin-relay"
const KEY = "ab".repeat(32)
const soon = () => new Date(Date.now() + 600_000)
const count = async (table: string) =>
  Number((await db.sql.query(`SELECT COUNT(*) AS n FROM ${table}`))[0]!.n)

const link = async (profileId: string, chatId: string, code: string) => {
  await createLinkCode({ profileId, codeHash: code, expiresAt: soon() })
  await claimLinkCode({ codeHash: code, chatId, name: "Example User", username: "example_user" })
  return confirmLink(profileId)
}
const push = (profileId: string, n: number) =>
  savePush({
    profileId,
    endpoint: `https://fcm.googleapis.com/fcm/send/${n}`,
    p256dh: "p",
    auth: "a",
    label: `Device ${n}`,
  })

describe("profiles and devices", () => {
  it("a device secret's hash opens its profile, another hash opens nothing", async () => {
    const profile = await createProfile("Europe/Berlin")
    await insertDevice({ tokenHash: "h1", profileId: profile.id, label: "Chrome on Mac" })
    expect((await getProfileByDevice("h1"))?.id).toBe(profile.id)
    expect(await getProfileByDevice("h2")).toBeNull()
  })

  it("deleting a profile takes everything tied to it along", async () => {
    const p = await createProfile("UTC")
    await insertDevice({ tokenHash: "h1", profileId: p.id, label: "x" })
    await upsertFollow({ profileId: p.id, network: NET, index: 22, kinds: {}, source: "button" })
    await link(p.id, "100", "c1")
    const device = await push(p.id, 1)
    await createPushTest("t1", device.id)
    await createLinkCode({ profileId: p.id, codeHash: "c2", expiresAt: soon() })
    const event = await insertEvent({
      network: NET,
      kind: "status",
      index: 22,
      payload: {},
      block: 1,
      dedupeKey: "k1",
    })
    await insertDelivery({ eventId: event!, profileId: p.id, channel: "bell", notBefore: new Date() })

    await deleteProfile(p.id)
    for (const table of [
      "alert_profiles",
      "alert_devices",
      "alert_follows",
      "alert_telegram",
      "alert_link_codes",
      "alert_push_subscriptions",
      "alert_push_tests",
      "alert_deliveries",
    ]) {
      expect(await count(table), table).toBe(0)
    }
    // The event itself is not personal data and stays.
    expect(await count("alert_events")).toBe(1)
  })
})

describe("linkWallet", () => {
  it("sets the wallet on a profile when no other profile has it", async () => {
    const p = await createProfile("UTC")
    expect(await linkWallet(p.id, KEY)).toBe(p.id)
    expect(await linkWallet(p.id, KEY)).toBe(p.id)
  })

  it("joins the wallet's existing profile: follows of both, devices and push move, the old one goes", async () => {
    const wallet = await createProfile("UTC")
    await linkWallet(wallet.id, KEY)
    await upsertFollow({ profileId: wallet.id, network: NET, index: 1, kinds: { votes: true }, source: "button" })
    await upsertFollow({ profileId: wallet.id, network: NET, index: 2, kinds: {}, source: "button" })
    await link(wallet.id, "100", "c1")

    const phone = await createProfile("UTC")
    await insertDevice({ tokenHash: "phone", profileId: phone.id, label: "x" })
    await upsertFollow({ profileId: phone.id, network: NET, index: 2, kinds: { votes: true }, source: "button" })
    await upsertFollow({ profileId: phone.id, network: NET, index: 3, kinds: {}, source: "button" })
    await link(phone.id, "200", "c2")
    await push(phone.id, 1)

    expect(await linkWallet(phone.id, KEY)).toBe(wallet.id)
    expect((await getProfileByDevice("phone"))?.id).toBe(wallet.id)
    const follows = await listFollows(wallet.id, NET)
    expect(follows.map((f) => f.referendum_index)).toEqual([3, 2, 1])
    // On a clash the wallet profile's own choice wins.
    expect(follows.find((f) => f.referendum_index === 2)?.kinds).toEqual({})
    expect(await listPush(wallet.id)).toHaveLength(1)
    // It already had a chat, so the phone's chat is dropped with the old profile.
    expect((await getTelegram(wallet.id))?.chat_id).toBe("100")
    expect(await getProfileByChat("200")).toBeNull()
    expect(await count("alert_profiles")).toBe(1)
  })

  it("moves the chat over when the wallet's profile has none", async () => {
    const wallet = await createProfile("UTC")
    await linkWallet(wallet.id, KEY)
    const phone = await createProfile("UTC")
    await link(phone.id, "200", "c2")
    await linkWallet(phone.id, KEY)
    expect((await getTelegram(wallet.id))?.chat_id).toBe("200")
  })
})

describe("follows", () => {
  it("an automatic follow never overwrites a choice, the button does", async () => {
    const p = await createProfile("UTC")
    const follow = { profileId: p.id, network: NET, index: 22 }
    expect(await followIfAbsent({ ...follow, kinds: { status: true }, source: "vote" })).toBe(true)
    expect(await followIfAbsent({ ...follow, kinds: { votes: true }, source: "own" })).toBe(false)
    await upsertFollow({ ...follow, kinds: { deadline: true }, source: "button" })
    const [row] = await listFollows(p.id, NET)
    expect(row).toMatchObject({ kinds: { deadline: true }, source: "vote" })
  })

  it("lists the referenda somebody wants the 24-hour reminder for", async () => {
    const a = await createProfile("UTC")
    const b = await createProfile("UTC")
    await upsertFollow({ profileId: a.id, network: NET, index: 5, kinds: { deadline: true }, source: "button" })
    await upsertFollow({ profileId: b.id, network: NET, index: 5, kinds: { deadline: true }, source: "button" })
    await upsertFollow({ profileId: b.id, network: NET, index: 6, kinds: { deadline: false }, source: "button" })
    await upsertFollow({ profileId: b.id, network: "canary-relay", index: 7, kinds: { deadline: true }, source: "button" })
    expect(await listDeadlineFollowed(NET)).toEqual([5])
  })
})

describe("the Telegram link", () => {
  it("needs both sides: the chat claims the code, then the website confirms", async () => {
    const p = await createProfile("UTC")
    await createLinkCode({ profileId: p.id, codeHash: "c1", expiresAt: soon() })
    expect(await isLinkCodeOpen("c1")).toBe(true)
    // Confirming before any chat claimed it links nothing.
    expect(await confirmLink(p.id)).toBeNull()

    const claim = { codeHash: "c1", chatId: "100", name: "Example User", username: null }
    expect(await claimLinkCode(claim)).toBe(true)
    expect(await getTelegram(p.id)).toBeNull()
    expect((await getLinkCode(p.id))?.chat_name).toBe("Example User")

    expect((await confirmLink(p.id))?.chat_id).toBe("100")
    expect((await getProfileByChat("100"))?.id).toBe(p.id)
  })

  it("a code works once and for one chat", async () => {
    const p = await createProfile("UTC")
    await createLinkCode({ profileId: p.id, codeHash: "c1", expiresAt: soon() })
    expect(await claimLinkCode({ codeHash: "c1", chatId: "100", name: "A", username: null })).toBe(true)
    expect(await claimLinkCode({ codeHash: "c1", chatId: "666", name: "B", username: null })).toBe(false)
    expect(await isLinkCodeOpen("c1")).toBe(false)
    expect((await confirmLink(p.id))?.chat_id).toBe("100")
    expect(await confirmLink(p.id)).toBeNull()
  })

  it("an expired or unknown code cannot be claimed", async () => {
    const p = await createProfile("UTC")
    await createLinkCode({ profileId: p.id, codeHash: "old", expiresAt: new Date(Date.now() - 1000) })
    const claim = { chatId: "100", name: "A", username: null }
    expect(await claimLinkCode({ ...claim, codeHash: "old" })).toBe(false)
    expect(await claimLinkCode({ ...claim, codeHash: "never" })).toBe(false)
    expect(await getLinkCode(p.id)).toBeNull()
  })

  it("a new code replaces the profile's earlier one", async () => {
    const p = await createProfile("UTC")
    await createLinkCode({ profileId: p.id, codeHash: "c1", expiresAt: soon() })
    await createLinkCode({ profileId: p.id, codeHash: "c2", expiresAt: soon() })
    expect(await isLinkCodeOpen("c1")).toBe(false)
    expect(await isLinkCodeOpen("c2")).toBe(true)
  })

  it("a chat belongs to one profile: linking it elsewhere moves it", async () => {
    const a = await createProfile("UTC")
    const b = await createProfile("UTC")
    await link(a.id, "100", "c1")
    await link(b.id, "100", "c2")
    expect(await getTelegram(a.id)).toBeNull()
    expect((await getProfileByChat("100"))?.id).toBe(b.id)
  })

  it("a paused chat is no recipient, and a handled update is not handled again", async () => {
    const p = await createProfile("UTC")
    await link(p.id, "100", "c1")
    expect((await listRecipients(NET, null))[0]?.has_telegram).toBe(true)
    await setTelegramPaused("100", true)
    expect((await listRecipients(NET, null))[0]?.has_telegram).toBe(false)

    expect(await markUpdateSeen(7)).toBe(true)
    expect(await markUpdateSeen(7)).toBe(false)
  })
})

describe("push devices", () => {
  it("keeps the five newest devices of a profile", async () => {
    const p = await createProfile("UTC")
    for (let n = 1; n <= 7; n += 1) {
      const row = await push(p.id, n)
      // Distinct creation times in the order of registration.
      await db.sql`UPDATE alert_push_subscriptions SET created_at = NOW() - ${`${10 - n} minutes`}::interval WHERE id = ${row.id}`
    }
    expect((await listPush(p.id)).map((d) => d.label)).toEqual([3, 4, 5, 6, 7].map((n) => `Device ${n}`))
  })

  it("an endpoint registered again moves to the profile that registers it", async () => {
    const a = await createProfile("UTC")
    const b = await createProfile("UTC")
    await push(a.id, 1)
    await push(b.id, 1)
    expect(await listPush(a.id)).toHaveLength(0)
    expect(await listPush(b.id)).toHaveLength(1)
  })

  it("a test receipt verifies its device once", async () => {
    const p = await createProfile("UTC")
    const device = await push(p.id, 1)
    await createPushTest("t1", device.id)
    expect(await arrivePushTest("wrong")).toBe(false)
    expect(await arrivePushTest("t1")).toBe(true)
    expect(await arrivePushTest("t1")).toBe(false)
    expect((await listPush(p.id))[0]?.verified_at).toBeInstanceOf(Date)
  })

  it("the first stored key wins", async () => {
    expect(await putKeyIfAbsent("k", { v: 1 })).toEqual({ v: 1 })
    expect(await putKeyIfAbsent("k", { v: 2 })).toEqual({ v: 1 })
  })
})

describe("events and the inbox", () => {
  const event = (dedupeKey: string) =>
    insertEvent({ network: NET, kind: "status", index: 22, payload: { status: "approved" }, block: 9, dedupeKey })

  it("stores an event once per dedupe key", async () => {
    expect(await event("k1")).toEqual(expect.any(String))
    expect(await event("k1")).toBeNull()
    expect(await count("alert_events")).toBe(1)
  })

  it("a delivery exists once per event, profile and channel; the bell row is the inbox", async () => {
    const p = await createProfile("UTC")
    const other = await createProfile("UTC")
    const id = (await event("k1"))!
    const delivery = { eventId: id, profileId: p.id, notBefore: new Date() }
    await insertDelivery({ ...delivery, channel: "bell" })
    await insertDelivery({ ...delivery, channel: "bell" })
    await insertDelivery({ ...delivery, channel: "push" })
    expect(await count("alert_deliveries")).toBe(2)

    expect(await listInbox(p.id, 10)).toMatchObject([{ kind: "status", referendum_index: 22, read_at: null }])
    expect(await countUnread(p.id)).toBe(1)
    expect(await listInbox(other.id, 10)).toEqual([])
    await markInboxRead(other.id)
    expect(await countUnread(p.id)).toBe(1)
    await markInboxRead(p.id)
    expect(await countUnread(p.id)).toBe(0)
  })

  it("lists every profile with its follow of the referendum and its channels", async () => {
    const a = await createProfile("UTC")
    const b = await createProfile("UTC")
    await upsertFollow({ profileId: a.id, network: NET, index: 22, kinds: { votes: true }, source: "button" })
    await push(a.id, 1)
    const rows = await listRecipients(NET, 22)
    expect(rows.find((r) => r.id === a.id)).toMatchObject({
      follow_kinds: { votes: true },
      has_push: true,
      has_telegram: false,
    })
    expect(rows.find((r) => r.id === b.id)).toMatchObject({ follow_kinds: null, has_push: false })
  })
})

describe("the cursor's lease", () => {
  const blocks = { network: NET, source: "blocks" }

  it("one tick at a time; the next one continues where the last one stopped", async () => {
    expect(await acquireCursor({ ...blocks, seconds: 60, initial: -1 })).toEqual({ position: -1 })
    expect(await acquireCursor({ ...blocks, seconds: 60, initial: -1 })).toBeNull()
    expect(await lastTickAt(NET)).toBeNull()

    await releaseCursor({ ...blocks, position: 500, ok: true })
    expect(await lastTickAt(NET)).toBeInstanceOf(Date)
    expect(await acquireCursor({ ...blocks, seconds: 60, initial: -1 })).toEqual({ position: 500 })
  })

  it("a lease left behind by a crashed tick runs out", async () => {
    await acquireCursor({ ...blocks, seconds: 60, initial: 7 })
    await db.sql`UPDATE alert_cursors SET lease_until = NOW() - INTERVAL '1 second'`
    expect(await acquireCursor({ ...blocks, seconds: 60, initial: -1 })).toEqual({ position: 7 })
  })

  it("a failed tick keeps the cursor and does not count as a successful one", async () => {
    await acquireCursor({ ...blocks, seconds: 60, initial: 7 })
    await releaseCursor({ ...blocks, position: 7, ok: false })
    expect(await lastTickAt(NET)).toBeNull()
  })
})
