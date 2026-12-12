import { NextResponse } from "next/server"
import { z } from "zod"
import { deletePush, savePush } from "@/lib/db/alerts"
import { alertRoute, badRequest, readJson } from "@/lib/alerts/guard"
import { currentProfile, deviceLabel, ensureProfile } from "@/lib/alerts/profile"
import { pushSubscriptionSchema } from "@/lib/alerts/push-endpoint"
import { safeTimeZone } from "@/lib/alerts/settings"
import { profileView } from "@/lib/alerts/view"
import { RATE_LIMITS } from "@/lib/rate-limit"

export const runtime = "nodejs"

const postSchema = z.object({
  subscription: pushSubscriptionSchema,
  timeZone: z.string().max(64).optional(),
})

/**
 * Register this browser for push. The endpoint must be a browser vendor's
 * push service (lib/alerts/push-endpoint.ts); anything else is refused.
 */
export const POST = alertRoute(RATE_LIMITS.alertsWrite, async (request) => {
  const parsed = postSchema.safeParse(await readJson(request))
  if (!parsed.success) return badRequest("This is not a push subscription the site accepts.")
  const label = deviceLabel(request.headers.get("user-agent"))
  const profile = await ensureProfile({ timeZone: safeTimeZone(parsed.data.timeZone), label })
  const { endpoint, keys } = parsed.data.subscription
  const device = await savePush({
    profileId: profile.id,
    endpoint,
    p256dh: keys.p256dh,
    auth: keys.auth,
    label,
  })
  return NextResponse.json({ ok: true, id: device.id, profile: await profileView(profile) })
})

const deleteSchema = z.object({ id: z.guid() })

/** Remove a push device of this profile. */
export const DELETE = alertRoute(RATE_LIMITS.alertsWrite, async (request) => {
  const parsed = deleteSchema.safeParse(await readJson(request))
  if (!parsed.success) return badRequest()
  const profile = await currentProfile()
  if (profile) await deletePush(profile.id, parsed.data.id)
  return NextResponse.json({ ok: true, profile: await profileView(profile) })
})
