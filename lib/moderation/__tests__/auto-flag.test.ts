import { describe, expect, it, vi, beforeEach } from "vitest"

vi.hoisted(() => {
  process.env.ANTHROPIC_API_KEY = "test-key"
})
const scan = vi.hoisted(() => ({
  next: null as unknown,
  models: [] as string[],
  plan: null as unknown,
  planError: null as Error | null,
  underLimit: true,
  usage: [] as unknown[][],
  health: [] as unknown[],
}))
vi.mock("@/lib/moderation/scan", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  scanImage: async (_: Buffer, opts: { model: string }) => {
    scan.models.push(opts.model)
    return scan.next
  },
}))
vi.mock("@/lib/moderation/settings-store", () => ({
  scanPlan: async () => {
    if (scan.planError) throw scan.planError
    return scan.plan
  },
  reserveScan: async () => scan.underLimit,
  noteScanUsage: async (...args: unknown[]) => {
    scan.usage.push(args)
  },
}))
vi.mock("@/lib/moderation/scan-health", () => ({
  noteScanHealth: async (outcome: unknown) => {
    scan.health.push(outcome)
  },
}))
vi.mock("@/lib/db/moderation", () => ({
  setState: async () => undefined,
  insertReport: async () => true,
}))

import { checkUpload, pdfPageEstimate } from "@/lib/moderation/auto-flag"
import { DEFAULT_SCAN_SETTINGS } from "@/lib/moderation/scan-settings"

const image = { kind: "image" as const, jpeg: async () => Buffer.from("jpeg") }
const verdict = (decision: "allow" | "review" | "block") => ({
  kind: "verdict",
  verdict: {
    decision,
    severity: "high",
    labels: ["recovery_phrase"],
    explanation: "A 12-word recovery phrase is readable.",
  },
  usage: { inputTokens: 1900, outputTokens: 80 },
})
const planWith = (over: Partial<typeof DEFAULT_SCAN_SETTINGS> = {}) => {
  const settings = { ...DEFAULT_SCAN_SETTINGS, enabled: true, ...over }
  return { model: settings.model, settings }
}

describe("checkUpload", () => {
  beforeEach(() => {
    scan.next = null
    scan.models = []
    scan.usage = []
    scan.health = []
    scan.plan = planWith()
    scan.planError = null
    scan.underLimit = true
  })

  it("rejects clear violations before anything is stored", async () => {
    scan.next = verdict("block")
    const d = await checkUpload(image, "wallet.png")
    expect(d.action).toBe("reject")
    expect(d.action === "reject" && d.message).toContain("recovery phrase")
  })

  it("holds clear violations for a moderator when admins chose that", async () => {
    scan.plan = planWith({ onClearViolation: "hold" })
    scan.next = verdict("block")
    expect((await checkUpload(image, "wallet.png")).action).toBe("store_blurred")
  })

  it("stores borderline images blurred, and treats a refusal the same way", async () => {
    scan.next = verdict("review")
    expect((await checkUpload(image, "a.png")).action).toBe("store_blurred")
    scan.next = { kind: "refused" }
    expect((await checkUpload(image, "a.png")).action).toBe("store_blurred")
  })

  it("uses the chosen model and counts the check", async () => {
    scan.plan = planWith({ model: "claude-sonnet-5" })
    scan.next = verdict("allow")
    await checkUpload(image, "a.png")
    expect(scan.models).toEqual(["claude-sonnet-5"])
    expect(scan.usage).toEqual([["images", "claude-sonnet-5", scan.next]])
  })

  it("stores without a check when checks or this kind are switched off", async () => {
    scan.plan = null
    scan.next = verdict("block")
    expect((await checkUpload(image, "a.png")).action).toBe("store")
    expect(scan.models).toEqual([])
  })

  it("holds what it can't check for reasons the uploader controls", async () => {
    scan.next = verdict("allow")
    const animated = { ...image, animated: true }
    expect((await checkUpload(animated, "a.gif")).action).toBe("store_blurred")
    const longPdf = Buffer.from(
      "%PDF-1.4\n" + "<< /Type /Page >>\n".repeat(31) + "<< /Type /Pages >>",
    )
    expect(pdfPageEstimate(longPdf)).toBe(31)
    expect((await checkUpload({ kind: "pdf", bytes: longPdf }, "long.pdf")).action).toBe(
      "store_blurred",
    )
    scan.next = { kind: "unavailable", reason: "API 400", cause: "input" }
    expect((await checkUpload(image, "huge.png")).action).toBe("store_blurred")
    // An answer the image provoked (cut off, not JSON) is held too.
    scan.next = { kind: "unavailable", reason: "stop_reason max_tokens", cause: "input" }
    expect((await checkUpload(image, "huge.png")).action).toBe("store_blurred")
    expect(scan.models).toHaveLength(2) // the animation and the long PDF were never sent
  })

  it("holds uploads once the daily limit is reached, or when the check can't be counted", async () => {
    // reserveScan is false in both cases (settings-store.test.ts).
    scan.underLimit = false
    scan.next = verdict("allow")
    const d = await checkUpload(image, "a.png")
    expect(d).toMatchObject({
      action: "store_blurred",
      outcome: { kind: "unavailable", cause: "input" },
    })
    expect(scan.models).toEqual([])
    expect(scan.health).toEqual([])
  })

  it("holds the upload whenever the check itself fails, never storing it unchecked", async () => {
    for (const outcome of [
      { kind: "unavailable", reason: "timeout", cause: "outage" },
      { kind: "unavailable", reason: "API error", cause: "outage" }, // connection or SDK timeout
      { kind: "unavailable", reason: "API 408", cause: "outage" },
      { kind: "unavailable", reason: "API 429", cause: "outage" },
      { kind: "unavailable", reason: "API 500", cause: "outage" },
      { kind: "unavailable", reason: "API 529", cause: "outage" },
      { kind: "unavailable", reason: "API 400", cause: "input" },
      { kind: "unavailable", reason: "API 400", cause: "config", problem: "request" },
    ]) {
      scan.next = outcome
      expect(await checkUpload(image, "a.png")).toEqual({ action: "store_blurred", outcome })
    }
    // A crash in the check (or in preparing the image) holds it too.
    expect(
      await checkUpload(
        { kind: "image", jpeg: async () => Promise.reject(new Error("sharp")) },
        "a.png",
      ),
    ).toMatchObject({ action: "store_blurred", outcome: { kind: "unavailable", cause: "outage" } })
  })

  it("holds the upload when it can't tell whether checks are on", async () => {
    scan.planError = new Error("settings unavailable")
    scan.next = verdict("allow")
    expect(await checkUpload(image, "a.png")).toMatchObject({
      action: "store_blurred",
      outcome: { kind: "unavailable", reason: "settings unavailable" },
    })
    expect(scan.models).toEqual([])
  })

  it("holds through a broken setup, and reports it", async () => {
    for (const problem of ["api_key", "permission", "model", "billing"]) {
      scan.next = { kind: "unavailable", reason: "API 4xx", cause: "config", problem }
      expect((await checkUpload(image, "a.png")).action).toBe("store_blurred")
    }
    expect(scan.health).toHaveLength(4)
    expect(scan.health[0]).toMatchObject({ cause: "config", problem: "api_key" })
    // Every finished check is reported, so the next one that works clears it.
    scan.next = verdict("allow")
    await checkUpload(image, "a.png")
    expect(scan.health.at(-1)).toBe(scan.next)
  })

  it("stores a file visibly only after an allow verdict, or with checks off", async () => {
    const outcomes: unknown[] = [
      verdict("allow"),
      verdict("review"),
      verdict("block"),
      { kind: "refused" },
      { kind: "unavailable", reason: "timeout", cause: "outage" },
      { kind: "unavailable", reason: "API 400", cause: "input" },
      { kind: "unavailable", reason: "API 402", cause: "config", problem: "billing" },
    ]
    const stored: unknown[] = []
    for (const outcome of outcomes) {
      scan.next = outcome
      if ((await checkUpload(image, "a.png")).action === "store") stored.push(outcome)
    }
    expect(stored).toEqual([outcomes[0]])
  })
})
