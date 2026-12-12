import { describe, expect, it } from "vitest"
import { cleanTitle, describeEvent, summarize, wholeTokens } from "@/lib/alerts/messages"

const ctx = { proposalTitle: "Fund the thing", network: "enjin-relay", ticker: "ENJ", decimals: 18 }

describe("describeEvent", () => {
  it("names the referendum and links to it on its network", () => {
    const t = describeEvent({ kind: "status", index: 22, payload: { status: "approved" } }, ctx)
    expect(t.title).toBe("Referendum #22 was approved")
    expect(t.body).toBe("Fund the thing. The decision is final.")
    expect(t.path).toBe("/proposals/22?network=enjin-relay")
  })

  it("works without a published title", () => {
    const t = describeEvent(
      { kind: "newReferendum", index: 23, payload: { track: null } },
      { ...ctx, proposalTitle: null },
    )
    expect(t).toMatchObject({ title: "New referendum #23", body: "Voting is open." })
  })

  it("says how long is really left when followed late", () => {
    const at = (hoursLeft: number) =>
      describeEvent({ kind: "deadline", index: 22, payload: { endsAtBlock: 1, hoursLeft } }, ctx).title
    expect(at(24)).toBe("The decision period of #22 ends in 24 hours")
    expect(at(5)).toBe("The decision period of #22 ends in about 5 hours")
    expect(at(1)).toBe("The decision period of #22 ends in about an hour")
  })

  it("counts votes in the singular and the plural, and names the largest when one is large", () => {
    const votes = (count: number, large: number) =>
      describeEvent(
        {
          kind: "votes",
          index: 22,
          payload: { count, aye: count, nay: 0, large, largest: (25_000n * 10n ** 18n).toString() },
        },
        ctx,
      )
    expect(votes(1, 0).title).toBe("1 new vote on #22")
    expect(votes(12, 0).body).toBe("Fund the thing. 12 aye, 0 nay.")
    expect(votes(12, 1).body).toBe("Fund the thing. 12 aye, 0 nay. Largest: 25,000 ENJ.")
  })

  it("opens the comments for a comment alert", () => {
    const t = describeEvent({ kind: "comments", index: 22, payload: { count: 2 } }, ctx)
    expect(t.title).toBe("2 new comments on #22")
    expect(t.path).toBe("/proposals/22?network=enjin-relay#comments")
  })
})

describe("cleanTitle", () => {
  it("flattens third-party text to one short line", () => {
    expect(cleanTitle("  Fund\n\nthe\tthing  ")).toBe("Fund the thing")
    expect(cleanTitle("a".repeat(200))).toHaveLength(80)
    expect(cleanTitle("a".repeat(200))!.endsWith("…")).toBe(true)
  })

  it("drops control and direction-override characters", () => {
    expect(cleanTitle("Pay‮evil\u0000 now")).toBe("Pay evil now")
    expect(cleanTitle("​\n")).toBeNull()
    expect(cleanTitle(null)).toBeNull()
  })
})

describe("wholeTokens", () => {
  it("rounds down to whole tokens and survives junk", () => {
    expect(wholeTokens("1999999999999999999", 18)).toBe("1")
    expect(wholeTokens("nope", 18)).toBe("0")
  })
})

describe("summarize", () => {
  it("lists the alerts and says how many more are in the bell", () => {
    const texts = Array.from({ length: 10 }, (_, i) => ({ title: `Alert ${i}`, body: "", path: "/" }))
    const s = summarize(texts)
    expect(s.title).toBe("10 alerts while you were away")
    expect(s.body.split("\n")).toHaveLength(9)
    expect(s.body).toContain("and 2 more in the bell")
  })
})
