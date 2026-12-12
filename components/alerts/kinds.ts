import type { AlertKind, AlertRule, FollowKind } from "@/lib/alerts/settings"

/** How each alert is named on the page, with one line that says when it fires. */
export const KIND_COPY: Record<AlertKind, { label: string; hint: string }> = {
  newReferendum: {
    label: "A new referendum is submitted",
    hint: "Any referendum, as soon as it is on chain.",
  },
  anyStatus: {
    label: "Any referendum changes status",
    hint: "Also referenda you do not follow. This can be a lot.",
  },
  status: {
    label: "The status changes",
    hint: "Deciding, confirming, approved, rejected, timed out, cancelled or killed.",
  },
  deadline: {
    label: "The decision period ends in 24 hours",
    hint: "One reminder per referendum, while there is still time to vote.",
  },
  votes: {
    label: "Someone votes",
    hint: "Grouped: one alert for all votes of a few minutes.",
  },
  withdrawals: {
    label: "A vote is withdrawn",
    hint: "Grouped like votes.",
  },
  comments: {
    label: "A new comment",
    hint: "Comments posted on this site.",
  },
}

/** Short names for the Alerts button on a referendum. */
export const FOLLOW_COPY: Record<FollowKind, string> = {
  status: "Status changes",
  deadline: "24 hours before the decision period ends",
  votes: "Someone votes",
  withdrawals: "A vote is withdrawn",
  comments: "New comments",
}

/** "Bell, push and Telegram": where a rule sends, given what is connected. */
export function destinations(rule: AlertRule, has: { push: boolean; telegram: boolean }): string {
  if (!rule.on) return "Off in settings"
  const names = ["Bell"]
  if (rule.push && has.push) names.push("push")
  if (rule.telegram && has.telegram) names.push("Telegram")
  return names.length === 1
    ? "Bell"
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`
}
