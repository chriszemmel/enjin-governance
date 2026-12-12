/**
 * What every alert route checks first, in one place: the feature is
 * switched on, there is a database, the caller is under the limit. A
 * missing table (migration 017 not applied yet) is answered as 503, like
 * a feature that is off, and every answer is `private, no-store`.
 */

import "server-only"
import { NextResponse, type NextRequest } from "next/server"
import { isDbConfigured } from "@/lib/db/client"
import { isMissingTable } from "@/lib/db/errors"
import { enforceRateLimit, ipFromHeaders, type RATE_LIMITS } from "@/lib/rate-limit"
import { alertsEnabled } from "./config"

type Limit = (typeof RATE_LIMITS)[keyof typeof RATE_LIMITS]

export const unavailable = (error = "Alerts are not available here.") =>
  NextResponse.json({ ok: false, error }, { status: 503 })

export const badRequest = (error = "Invalid request.") =>
  NextResponse.json({ ok: false, error }, { status: 400 })

/** Wrap an alert route. `limit` is counted per IP. */
export function alertRoute(
  limit: Limit,
  handler: (request: NextRequest) => Promise<NextResponse>,
): (request: NextRequest) => Promise<NextResponse> {
  return async (request) => {
    const res = await guarded(limit, handler, request)
    res.headers.set("Cache-Control", "private, no-store")
    return res
  }
}

async function guarded(
  limit: Limit,
  handler: (request: NextRequest) => Promise<NextResponse>,
  request: NextRequest,
): Promise<NextResponse> {
  if (!alertsEnabled() || !isDbConfigured()) return unavailable()
  const rl = await enforceRateLimit({ ...limit, identity: ipFromHeaders(request.headers) })
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Too many requests. Try again in a moment." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } },
    )
  }
  try {
    return await handler(request)
  } catch (err) {
    if (isMissingTable(err)) return unavailable("Alerts are not set up on this site yet.")
    throw err
  }
}

/** The JSON body, or null when there is none or it is not JSON. */
export async function readJson(request: NextRequest): Promise<unknown> {
  try {
    return await request.json()
  } catch {
    return null
  }
}
