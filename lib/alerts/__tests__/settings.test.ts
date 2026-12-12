import { describe, expect, it } from "vitest"
import {
  ALERT_KINDS,
  DEFAULT_SETTINGS,
  ESSENTIALS_RULES,
  KEY_MOMENTS,
  followCount,
  presetOf,
  readFollowKinds,
  readSettings,
  rulesOfPreset,
  safeTimeZone,
} from "@/lib/alerts/settings"

describe("presets", () => {
  it("starts on Essentials: decisions and deadlines everywhere, busy kinds in the bell only", () => {
    expect(presetOf(DEFAULT_SETTINGS)).toBe("essentials")
    expect(ESSENTIALS_RULES.status).toEqual({ on: true, push: true, telegram: true })
    expect(ESSENTIALS_RULES.deadline).toEqual({ on: true, push: true, telegram: true })
    expect(ESSENTIALS_RULES.votes).toEqual({ on: true, push: false, telegram: false })
    expect(ESSENTIALS_RULES.anyStatus.on).toBe(false)
  })

  it("Everything turns every row on for every channel", () => {
    const rules = rulesOfPreset("everything")
    for (const kind of ALERT_KINDS) expect(rules[kind]).toEqual({ on: true, push: true, telegram: true })
    expect(presetOf({ ...DEFAULT_SETTINGS, rules })).toBe("everything")
  })

  it("is Custom as soon as one switch differs", () => {
    const rules = rulesOfPreset("essentials")
    rules.comments.push = true
    expect(presetOf({ ...DEFAULT_SETTINGS, rules })).toBe("custom")
  })

  it("hands out copies, so changing a preset's rules never changes the preset", () => {
    rulesOfPreset("essentials").status.on = false
    expect(ESSENTIALS_RULES.status.on).toBe(true)
  })
})

describe("readSettings", () => {
  it("gives the defaults for nothing, null or junk", () => {
    expect(readSettings(undefined)).toEqual(DEFAULT_SETTINGS)
    expect(readSettings(null)).toEqual(DEFAULT_SETTINGS)
    expect(readSettings("x")).toEqual(DEFAULT_SETTINGS)
    expect(readSettings({ voteMode: "loud" })).toEqual(DEFAULT_SETTINGS)
  })

  it("keeps what is stored and fills in what a later version added", () => {
    const stored = { voteMode: "large", rules: { votes: { on: false } }, quietHours: { on: false } }
    const s = readSettings(stored)
    expect(s.voteMode).toBe("large")
    expect(s.rules.votes).toEqual({ on: false, push: false, telegram: false })
    expect(s.rules.status).toEqual(ESSENTIALS_RULES.status)
    expect(s.quietHours).toEqual({ on: false, start: "22:00", end: "07:00" })
  })

  it("refuses a time that is not a clock time", () => {
    expect(readSettings({ quietHours: { start: "25:00" } })).toEqual(DEFAULT_SETTINGS)
  })
})

describe("follows", () => {
  it("Key moments is status and the 24-hour reminder", () => {
    expect(KEY_MOMENTS).toEqual({
      status: true,
      deadline: true,
      votes: false,
      withdrawals: false,
      comments: false,
    })
    expect(followCount(KEY_MOMENTS)).toBe(2)
    expect(followCount(null)).toBe(0)
  })

  it("reads stored switches over Key moments", () => {
    expect(readFollowKinds({ votes: true }).votes).toBe(true)
    expect(readFollowKinds({ votes: "yes" })).toEqual(KEY_MOMENTS)
  })
})

describe("safeTimeZone", () => {
  it("keeps a zone the runtime knows and falls back to UTC", () => {
    expect(safeTimeZone("Europe/Berlin")).toBe("Europe/Berlin")
    expect(safeTimeZone("Mars/Olympus")).toBe("UTC")
    expect(safeTimeZone(5)).toBe("UTC")
    expect(safeTimeZone("x".repeat(100))).toBe("UTC")
  })
})
