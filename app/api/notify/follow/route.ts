import { NextResponse } from "next/server"
import { z } from "zod"
import { deleteFollow, upsertFollow } from "@/lib/db/alerts"
import { alertsChain } from "@/lib/alerts/config"
import { alertRoute, badRequest, readJson } from "@/lib/alerts/guard"
import { currentProfile, deviceLabel, ensureProfile } from "@/lib/alerts/profile"
import { followKindsSchema, safeTimeZone } from "@/lib/alerts/settings"
import { profileView } from "@/lib/alerts/view"
import { RATE_LIMITS } from "@/lib/rate-limit"

export const runtime = "nodejs"

const schema = z.object({
  index: z.number().int().min(0).max(1_000_000),
  /** The referendum's switches; null stops its alerts. */
  kinds: followKindsSchema.nullable(),
  timeZone: z.string().max(64).optional(),
})

/** The Alerts button on a referendum. The first use creates the profile. */
export const PUT = alertRoute(RATE_LIMITS.alertsWrite, async (request) => {
  const parsed = schema.safeParse(await readJson(request))
  if (!parsed.success) return badRequest()
  const { index, kinds } = parsed.data
  const network = alertsChain().id

  if (kinds === null) {
    const existing = await currentProfile()
    if (existing) await deleteFollow(existing.id, network, index)
    return NextResponse.json({ ok: true, profile: await profileView(existing) })
  }
  const profile = await ensureProfile({
    timeZone: safeTimeZone(parsed.data.timeZone),
    label: deviceLabel(request.headers.get("user-agent")),
  })
  await upsertFollow({ profileId: profile.id, network, index, kinds, source: "button" })
  return NextResponse.json({ ok: true, profile: await profileView(profile) })
})
