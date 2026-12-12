/**
 * The words of an alert, the same in the bell, in a push and in Telegram.
 *
 * Everything here is public chain or page data. A proposal title is text
 * someone else wrote: it is cut, stripped of control characters and only
 * ever placed as plain text (Telegram messages are sent without a parse
 * mode, the page renders text nodes).
 *
 * Pure.
 */

import type { AlertEvent, StatusName } from "./events"

export type AlertText = {
  title: string
  body: string
  /** Site path the alert opens. */
  path: string
}

type MessageContext = {
  /** Published title of the referendum, when this site has one. */
  proposalTitle: string | null
  network: string
  ticker: string
  decimals: number
}

const STATUS_TEXT: Record<StatusName, { title: (n: string) => string; body: string }> = {
  deciding: {
    title: (n) => `${n} entered its decision period`,
    body: "Voting now counts towards the decision.",
  },
  confirming: {
    title: (n) => `${n} is confirming`,
    body: "It passes if approval and support hold through the confirm period.",
  },
  confirmAborted: {
    title: (n) => `${n} left the confirm period`,
    body: "Approval or support fell below the threshold. The decision period goes on.",
  },
  approved: { title: (n) => `${n} was approved`, body: "The decision is final." },
  rejected: { title: (n) => `${n} was rejected`, body: "The decision is final." },
  timedOut: {
    title: (n) => `${n} timed out`,
    body: "No decision deposit was placed in time.",
  },
  cancelled: { title: (n) => `${n} was cancelled`, body: "The deposits are returned." },
  killed: { title: (n) => `${n} was killed`, body: "The deposits are slashed." },
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** Third-party text as a short single line. */
export function cleanTitle(raw: string | null, max = 80): string | null {
  if (!raw) return null
  // Control and invisible formatting characters out, whitespace to one space.
  const flat = raw
    .replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
  if (!flat) return null
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat
}

/** Whole tokens with thousands separators, rounded down. */
export function wholeTokens(planck: string, decimals: number): string {
  let value: bigint
  try {
    value = BigInt(planck)
  } catch {
    return "0"
  }
  return (value / 10n ** BigInt(decimals)).toLocaleString("en-US")
}

function referendumPath(network: string, index: number): string {
  return `/proposals/${index}?network=${encodeURIComponent(network)}`
}

export function describeEvent(event: AlertEvent, ctx: MessageContext): AlertText {
  const name = `Referendum #${event.index}`
  const title = cleanTitle(ctx.proposalTitle)
  const path = referendumPath(ctx.network, event.index)
  const withTitle = (body: string) => (title ? `${title}. ${body}` : body)

  switch (event.kind) {
    case "newReferendum":
      return { title: `New referendum #${event.index}`, body: title ?? "Voting is open.", path }
    case "status": {
      const text = STATUS_TEXT[event.payload.status]
      return { title: text.title(name), body: withTitle(text.body), path }
    }
    case "deadline": {
      // Followed with less than a day left: say how long is really left.
      const hours = event.payload.hoursLeft
      const left = hours >= 23 ? "24 hours" : hours <= 1 ? "about an hour" : `about ${hours} hours`
      return {
        title: `The decision period of #${event.index} ends in ${left}`,
        body: withTitle("Vote or change your vote before it closes."),
        path,
      }
    }
    case "votes": {
      const { count, aye, nay, large, largest } = event.payload
      const split = `${aye} aye, ${nay} nay.`
      const big =
        large > 0 ? ` Largest: ${wholeTokens(largest, ctx.decimals)} ${ctx.ticker}.` : ""
      return {
        title: `${plural(count, "new vote", "new votes")} on #${event.index}`,
        body: withTitle(`${split}${big}`),
        path,
      }
    }
    case "withdrawals":
      return {
        title: `${plural(event.payload.count, "vote", "votes")} withdrawn on #${event.index}`,
        body: withTitle("The tally changed."),
        path,
      }
    case "comments":
      return {
        title: `${plural(event.payload.count, "new comment", "new comments")} on #${event.index}`,
        body: withTitle("Open the referendum to read the discussion."),
        path: `${path}#comments`,
      }
  }
}

/** What a push shows when the lock-screen text is kept generic. */
export const GENERIC_PUSH: Pick<AlertText, "title" | "body"> = {
  title: "Referendum update",
  body: "Open Enjin Governance to see what changed.",
}

/** Several alerts in one message: after quiet hours, or when many are due at once. */
export function summarize(texts: AlertText[], max = 8): AlertText {
  const lines = texts.slice(0, max).map((t) => `• ${t.title}`)
  if (texts.length > max) lines.push(`and ${texts.length - max} more in the bell`)
  return {
    title: `${texts.length} alerts while you were away`,
    body: lines.join("\n"),
    path: "/account/notifications",
  }
}
