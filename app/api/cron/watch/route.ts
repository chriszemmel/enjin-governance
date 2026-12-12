import { timingSafeEqual } from "node:crypto"
import { NextResponse, type NextRequest } from "next/server"
import { isDbConfigured } from "@/lib/db/client"
import { isMissingTable } from "@/lib/db/errors"
import { alertsEnabled } from "@/lib/alerts/config"
import { runTick } from "@/lib/alerts/tick"
import { env } from "@/lib/env"

export const runtime = "nodejs"
export const maxDuration = 60

function authorized(request: NextRequest, secret: string): boolean {
  const given = Buffer.from(request.headers.get("authorization") ?? "")
  const expected = Buffer.from(`Bearer ${secret}`)
  return given.length === expected.length && timingSafeEqual(given, expected)
}

/**
 * One detector tick, for a scheduler to call every five minutes with
 * `Authorization: Bearer <CRON_SECRET>` (what Vercel Cron sends). Answers
 * with counts only.
 */
async function tick(request: NextRequest): Promise<NextResponse> {
  const secret = env.CRON_SECRET
  if (!alertsEnabled() || !isDbConfigured() || !secret) {
    return NextResponse.json({ ok: false }, { status: 503 })
  }
  if (!authorized(request, secret)) {
    return NextResponse.json({ ok: false }, { status: 401 })
  }
  try {
    return NextResponse.json({ ok: true, ...(await runTick()) })
  } catch (err) {
    if (isMissingTable(err)) return NextResponse.json({ ok: false }, { status: 503 })
    return NextResponse.json({ ok: false }, { status: 500 })
  }
}

export const GET = tick
export const POST = tick
