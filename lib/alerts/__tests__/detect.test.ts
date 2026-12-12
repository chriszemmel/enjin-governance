import { describe, expect, it } from "vitest"
import { collectChainEvents, type ChainRecord } from "@/lib/alerts/detect"
import { publicKeyOf } from "@/lib/chain/ss58"

const NET = "enjin-relay"
const ALICE = "enD9wdMEaQa3MEDUc7dtsCC86JYGMN5JBE2NBRoMyC37dX4iA"
const ENJ = 10n ** 18n
const hex = (n: bigint) => `0x${n.toString(16)}`

const rec = (block: number, section: string, method: string, data: Record<string, unknown>): ChainRecord => ({
  block,
  section,
  method,
  data,
})
const voted = (block: number, index: number, vote: unknown, who = ALICE) =>
  rec(block, "convictionVoting", "Voted", { who, vote, pollIndex: index })

describe("collectChainEvents", () => {
  it("maps the referenda events to a new referendum and its status changes", () => {
    const { drafts } = collectChainEvents(NET, 18, [
      rec(10, "referenda", "Submitted", { index: 23, track: 203 }),
      rec(11, "referenda", "DecisionStarted", { index: 22 }),
      rec(12, "referenda", "ConfirmStarted", { index: 22 }),
      rec(13, "referenda", "Confirmed", { index: 22 }),
      rec(13, "referenda", "Approved", { index: 22 }),
      rec(14, "referenda", "DecisionDepositPlaced", { index: 23 }),
    ])
    expect(drafts.map((d) => [d.kind, d.index, d.payload])).toEqual([
      ["newReferendum", 23, { track: 203 }],
      ["status", 22, { status: "deciding" }],
      ["status", 22, { status: "confirming" }],
      // Confirmed and Approved fire together: one alert.
      ["status", 22, { status: "approved" }],
    ])
  })

  it("keys a status on its block, so a second confirm period is a second alert", () => {
    const { drafts } = collectChainEvents(NET, 18, [
      rec(12, "referenda", "ConfirmStarted", { index: 22 }),
      rec(40, "referenda", "ConfirmStarted", { index: 22 }),
    ])
    expect(new Set(drafts.map((d) => d.dedupeKey)).size).toBe(2)
  })

  it("groups the votes of a referendum into one alert with the split and the largest", () => {
    const { drafts, voters } = collectChainEvents(NET, 18, [
      voted(10, 22, { standard: { vote: "0x81", balance: hex(25_000n * ENJ) } }),
      voted(11, 22, { standard: { vote: "0x01", balance: 5 } }),
      voted(12, 22, { split: { aye: hex(3n * ENJ), nay: hex(ENJ) } }),
      voted(12, 22, { splitAbstain: { aye: 0, nay: 0, abstain: hex(ENJ) } }),
      voted(12, 7, { standard: { vote: "0x80", balance: 1 } }),
    ])
    const group = drafts.find((d) => d.kind === "votes" && d.index === 22)!
    expect(group.payload).toEqual({
      count: 4,
      aye: 2,
      nay: 1,
      large: 1,
      largest: (25_000n * ENJ).toString(),
    })
    expect(group.dedupeKey).toBe("enjin-relay:votes:22:10")
    expect(drafts.filter((d) => d.kind === "votes")).toHaveLength(2)
    expect([...voters.get(22)!]).toEqual([publicKeyOf(ALICE)])
  })

  it("counts withdrawals apart from votes", () => {
    const { drafts } = collectChainEvents(NET, 18, [
      rec(10, "convictionVoting", "VoteRemoved", { who: ALICE, pollIndex: 22 }),
      rec(11, "convictionVoting", "VoteRemoved", { who: ALICE, pollIndex: 22 }),
    ])
    expect(drafts).toEqual([
      expect.objectContaining({ kind: "withdrawals", index: 22, payload: { count: 2 } }),
    ])
  })

  it("ignores other pallets, missing indices and an address it cannot decode", () => {
    const { drafts, voters } = collectChainEvents(NET, 18, [
      rec(10, "balances", "Transfer", { index: 1 }),
      rec(10, "referenda", "Approved", {}),
      rec(10, "convictionVoting", "Voted", { who: "nonsense", vote: {}, pollIndex: 22 }),
      rec(10, "convictionVoting", "Delegated", { who: ALICE }),
    ])
    expect(drafts).toHaveLength(1)
    expect(drafts[0]).toMatchObject({ kind: "votes", payload: { count: 1, aye: 0, nay: 0 } })
    expect(voters.size).toBe(0)
  })

  it("gives the same keys when the same blocks are read again within a longer range", () => {
    const first = [voted(10, 22, { standard: { vote: "0x81", balance: 1 } })]
    const again = [...first, voted(15, 22, { standard: { vote: "0x81", balance: 1 } })]
    const key = (records: ChainRecord[]) => collectChainEvents(NET, 18, records).drafts[0]!.dedupeKey
    expect(key(again)).toBe(key(first))
  })
})
