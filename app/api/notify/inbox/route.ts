import { after, NextResponse } from "next/server"
import { countUnread, listInbox, markInboxRead } from "@/lib/db/alerts"
import { alertsChain } from "@/lib/alerts/config"
import type { AlertEvent } from "@/lib/alerts/events"
import { alertRoute } from "@/lib/alerts/guard"
import { describeEvent } from "@/lib/alerts/messages"
import { currentProfile } from "@/lib/alerts/profile"
import { runTick, tickIsDue } from "@/lib/alerts/tick"
import { loadProposalSeo } from "@/lib/seo/proposal"
import { RATE_LIMITS } from "@/lib/rate-limit"

export const runtime = "nodejs"
export const maxDuration = 60

const INBOX_SIZE = 50

/**
 * The bell: this profile's latest alerts and how many are unread.
 *
 * An open page also keeps the detector going. When the scheduler has not
 * called for longer than its interval, a tick runs after this response
 * (the cursor's lease keeps it to one at a time).
 */
export const GET = alertRoute(RATE_LIMITS.alertsRead, async () => {
  after(async () => {
    if (await tickIsDue().catch(() => false)) await runTick().catch(() => {})
  })
  const profile = await currentProfile()
  if (!profile) return NextResponse.json({ ok: true, items: [], unread: 0 })

  const chain = alertsChain()
  const [rows, unread] = await Promise.all([
    listInbox(profile.id, INBOX_SIZE),
    countUnread(profile.id),
  ])
  const titles = new Map<number, string | null>()
  for (const index of new Set(rows.map((r) => r.referendum_index))) {
    if (index == null) continue
    titles.set(index, (await loadProposalSeo(chain.id, index).catch(() => null))?.title ?? null)
  }
  return NextResponse.json({
    ok: true,
    unread,
    items: rows.map((r) => {
      const text = describeEvent(
        { kind: r.kind, index: r.referendum_index ?? 0, payload: r.payload } as AlertEvent,
        {
          proposalTitle: titles.get(r.referendum_index ?? -1) ?? null,
          network: r.network,
          ticker: chain.ticker,
          decimals: chain.decimals,
        },
      )
      return {
        id: r.id,
        kind: r.kind,
        index: r.referendum_index,
        title: text.title,
        body: text.body,
        path: text.path,
        createdAt: r.created_at.toISOString(),
        read: r.read_at !== null,
      }
    }),
  })
})

/** Mark everything in the bell as read. */
export const POST = alertRoute(RATE_LIMITS.alertsWrite, async () => {
  const profile = await currentProfile()
  if (profile) await markInboxRead(profile.id)
  return NextResponse.json({ ok: true })
})
