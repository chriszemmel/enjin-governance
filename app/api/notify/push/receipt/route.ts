import { NextResponse } from "next/server"
import { z } from "zod"
import { arrivePushTest } from "@/lib/db/alerts"
import { alertRoute, badRequest, readJson } from "@/lib/alerts/guard"
import { hashSecret } from "@/lib/alerts/profile"
import { RATE_LIMITS } from "@/lib/rate-limit"

export const runtime = "nodejs"

const schema = z.object({ receipt: z.string().regex(/^[0-9a-f]{64}$/) })

/**
 * The service worker reports that a test alert arrived. The token is the
 * proof: random, single use, ten minutes. No cookie is needed, because a
 * service worker woken by a push may not have one.
 */
export const POST = alertRoute(RATE_LIMITS.alertsWrite, async (request) => {
  const parsed = schema.safeParse(await readJson(request))
  if (!parsed.success) return badRequest()
  return NextResponse.json({ ok: true, arrived: await arrivePushTest(hashSecret(parsed.data.receipt)) })
})
