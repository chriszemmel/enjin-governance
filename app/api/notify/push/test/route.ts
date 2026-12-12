import { NextResponse } from "next/server"
import { z } from "zod"
import { createPushTest, listPush } from "@/lib/db/alerts"
import { alertRoute, badRequest, readJson } from "@/lib/alerts/guard"
import { currentProfile, freshSecret, hashSecret } from "@/lib/alerts/profile"
import { sendPush } from "@/lib/alerts/push"
import { RATE_LIMITS } from "@/lib/rate-limit"

export const runtime = "nodejs"

const schema = z.object({ id: z.guid() })

/**
 * Send a test alert to one device of this profile. It carries a single-use
 * token; the device's service worker reports it back
 * (/api/notify/push/receipt), and only then does the page say push works.
 */
export const POST = alertRoute(RATE_LIMITS.alertsPushTest, async (request) => {
  const parsed = schema.safeParse(await readJson(request))
  if (!parsed.success) return badRequest()
  const profile = await currentProfile()
  const device = profile
    ? (await listPush(profile.id)).find((d) => d.id === parsed.data.id)
    : undefined
  if (!device) {
    return NextResponse.json({ ok: false, error: "No such device." }, { status: 404 })
  }
  const receipt = freshSecret()
  await createPushTest(hashSecret(receipt), device.id)
  const outcome = await sendPush(device, {
    title: "Test alert",
    body: "Push works on this device. This is a test, not a referendum update.",
    path: "/account/notifications",
    tag: "test",
    receipt,
  })
  // "accepted" is the push service's answer, not proof of arrival.
  return NextResponse.json({ ok: true, accepted: outcome === "sent", outcome })
})
