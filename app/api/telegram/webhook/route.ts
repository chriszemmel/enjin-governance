import { timingSafeEqual } from "node:crypto"
import { NextResponse, type NextRequest } from "next/server"
import { isDbConfigured } from "@/lib/db/client"
import { markUpdateSeen } from "@/lib/db/alerts"
import { alertsEnabled } from "@/lib/alerts/config"
import { handleTelegramUpdate, type TelegramUpdate } from "@/lib/alerts/telegram"
import { env } from "@/lib/env"
import { enforceRateLimit, RATE_LIMITS } from "@/lib/rate-limit"

export const runtime = "nodejs"

function sameSecret(given: string | null, expected: string): boolean {
  if (!given) return false
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

/**
 * Telegram calls this for every message to the alerts bot.
 *
 * The secret header is compared before anything is parsed. After that the
 * answer is always 200: Telegram repeats a call that fails, and a message
 * that cannot be handled will not be handled better the second time. A
 * repeated update id is dropped.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const secret = env.TELEGRAM_WEBHOOK_SECRET
  if (!alertsEnabled() || !isDbConfigured() || !secret) {
    return NextResponse.json({ ok: false }, { status: 503 })
  }
  if (!sameSecret(request.headers.get("x-telegram-bot-api-secret-token"), secret)) {
    return NextResponse.json({ ok: false }, { status: 401 })
  }
  const done = NextResponse.json({ ok: true })
  const rl = await enforceRateLimit({ ...RATE_LIMITS.alertsWebhook, identity: "telegram" })
  if (!rl.allowed) return done
  try {
    const update = (await request.json()) as TelegramUpdate
    if (typeof update.update_id !== "number" || !(await markUpdateSeen(update.update_id))) {
      return done
    }
    await handleTelegramUpdate(update)
  } catch {
    // Answered 200 all the same; see above.
  }
  return done
}
