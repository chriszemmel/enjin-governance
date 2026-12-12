import { describe, expect, it } from "vitest"
import { isLargeVote, quietUntil, routeEvent, type AlertEvent, type Recipient } from "@/lib/alerts/events"
import { DEFAULT_SETTINGS, KEY_MOMENTS, rulesOfPreset } from "@/lib/alerts/settings"

const all: Recipient = {
  settings: { ...DEFAULT_SETTINGS, rules: rulesOfPreset("everything") },
  follow: { status: true, deadline: true, votes: true, withdrawals: true, comments: true },
  hasPush: true,
  hasTelegram: true,
}
const essentials: Recipient = { ...all, settings: DEFAULT_SETTINGS, follow: KEY_MOMENTS }

const status: AlertEvent = { kind: "status", index: 22, payload: { status: "approved" } }
const votes = (large: number): AlertEvent => ({
  kind: "votes",
  index: 22,
  payload: { count: 3, aye: 3, nay: 0, large, largest: "0" },
})

describe("routeEvent", () => {
  it("sends a followed referendum's status change to every connected channel", () => {
    expect(routeEvent(status, essentials)).toEqual(["bell", "push", "telegram"])
  })

  it("leaves out a channel that is not connected", () => {
    expect(routeEvent(status, { ...essentials, hasPush: false })).toEqual(["bell", "telegram"])
    expect(routeEvent(status, { ...essentials, hasTelegram: false, hasPush: false })).toEqual(["bell"])
  })

  it("tells nobody about a referendum they do not follow, unless 'any status change' is on", () => {
    expect(routeEvent(status, { ...essentials, follow: null })).toEqual([])
    expect(routeEvent(status, { ...all, follow: null })).toEqual(["bell", "push", "telegram"])
  })

  it("uses the follow's own switches: votes are off under Key moments", () => {
    expect(routeEvent(votes(0), essentials)).toEqual([])
    expect(routeEvent(votes(0), { ...essentials, follow: { ...KEY_MOMENTS, votes: true } })).toEqual(["bell"])
  })

  it("a switch that is off in Settings silences the kind everywhere", () => {
    const rules = rulesOfPreset("everything")
    rules.status.on = false
    rules.anyStatus.on = false
    expect(routeEvent(status, { ...all, settings: { ...all.settings, rules } })).toEqual([])
  })

  it("'only large votes' drops a group without one", () => {
    const large = { ...all, settings: { ...all.settings, voteMode: "large" as const } }
    expect(routeEvent(votes(0), large)).toEqual([])
    expect(routeEvent(votes(1), large)).toEqual(["bell", "push", "telegram"])
  })

  it("a new referendum needs no follow", () => {
    const event: AlertEvent = { kind: "newReferendum", index: 23, payload: { track: 203 } }
    expect(routeEvent(event, { ...essentials, follow: null })).toEqual(["bell"])
  })
})

describe("quietUntil", () => {
  const quiet = { on: true, start: "22:00", end: "07:00" }
  const at = (iso: string) => new Date(iso)

  it("holds an alert at night until the morning, in the profile's time zone", () => {
    // 23:30 in Berlin (UTC+1 in December) is 22:30 UTC.
    expect(quietUntil(at("2026-12-12T22:30:00Z"), "Europe/Berlin", quiet)?.toISOString()).toBe(
      "2026-12-13T06:00:00.000Z",
    )
    // After midnight, still inside the window.
    expect(quietUntil(at("2026-12-13T03:00:00Z"), "Europe/Berlin", quiet)?.toISOString()).toBe(
      "2026-12-13T06:00:00.000Z",
    )
  })

  it("is not quiet during the day, at the end of the window, or when switched off", () => {
    expect(quietUntil(at("2026-12-12T12:00:00Z"), "Europe/Berlin", quiet)).toBeNull()
    expect(quietUntil(at("2026-12-13T06:00:00Z"), "Europe/Berlin", quiet)).toBeNull()
    expect(quietUntil(at("2026-12-12T22:30:00Z"), "Europe/Berlin", { ...quiet, on: false })).toBeNull()
  })

  it("the same instant is day in one zone and night in another", () => {
    const now = at("2026-12-12T22:30:00Z")
    expect(quietUntil(now, "America/Los_Angeles", quiet)).toBeNull()
    expect(quietUntil(now, "Europe/Berlin", quiet)).not.toBeNull()
  })

  it("handles a window inside one day and an empty one", () => {
    const noon = { on: true, start: "12:00", end: "14:00" }
    expect(quietUntil(at("2026-12-12T13:00:00Z"), "UTC", noon)?.toISOString()).toBe("2026-12-12T14:00:00.000Z")
    expect(quietUntil(at("2026-12-12T15:00:00Z"), "UTC", noon)).toBeNull()
    expect(quietUntil(at("2026-12-12T13:00:00Z"), "UTC", { on: true, start: "09:00", end: "09:00" })).toBeNull()
  })

  it("never holds longer than the window, so the 24-hour reminder cannot be missed", () => {
    for (let h = 0; h < 24; h += 1) {
      const now = new Date(Date.UTC(2026, 11, 12, h, 17))
      const until = quietUntil(now, "UTC", quiet)
      if (until) expect(until.getTime() - now.getTime()).toBeLessThanOrEqual(9 * 3600_000)
    }
  })
})

describe("isLargeVote", () => {
  it("is 10,000 tokens or more", () => {
    expect(isLargeVote(10_000n * 10n ** 18n, 18)).toBe(true)
    expect(isLargeVote(10_000n * 10n ** 18n - 1n, 18)).toBe(false)
  })
})
