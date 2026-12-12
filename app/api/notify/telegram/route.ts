import { randomBytes } from "node:crypto"
import { NextResponse } from "next/server"
import { z } from "zod"
import { confirmLink, createLinkCode, deleteTelegram, dropLinkCodes } from "@/lib/db/alerts"
import { alertRoute, badRequest, readJson, unavailable } from "@/lib/alerts/guard"
import { currentProfile, deviceLabel, ensureProfile } from "@/lib/alerts/profile"
import { safeTimeZone } from "@/lib/alerts/settings"
import {
  alertsBotToken,
  botUsername,
  hashLinkCode,
  sendAlertMessage,
} from "@/lib/alerts/telegram"
import { profileView } from "@/lib/alerts/view"
import { enforceRateLimit, ipFromHeaders, RATE_LIMITS } from "@/lib/rate-limit"

export const runtime = "nodejs"

/** A link code is good for ten minutes and one chat. */
const CODE_TTL_MS = 10 * 60_000

const schema = z.object({
  action: z.enum(["start", "confirm", "reject"]),
  timeZone: z.string().max(64).optional(),
})

/**
 * Connect Telegram, in two steps that both need a tap.
 *
 *   start    makes a one-time code and answers with the t.me link. In the
 *            chat the person presses Start, then "Link this chat".
 *   confirm  the website's "Yes, link it": only now is the chat linked.
 *   reject   "That is not me": the request is dropped.
 */
export const POST = alertRoute(RATE_LIMITS.alertsWrite, async (request) => {
  if (!alertsBotToken()) return unavailable("Telegram alerts are not set up on this site.")
  const parsed = schema.safeParse(await readJson(request))
  if (!parsed.success) return badRequest()

  if (parsed.data.action === "start") {
    const rl = await enforceRateLimit({
      ...RATE_LIMITS.alertsTelegramLink,
      identity: ipFromHeaders(request.headers),
    })
    if (!rl.allowed) {
      return NextResponse.json(
        { ok: false, error: "Too many link requests. Try again in a few minutes." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } },
      )
    }
    const username = await botUsername()
    if (!username) return unavailable("The Telegram bot cannot be reached right now.")
    const profile = await ensureProfile({
      timeZone: safeTimeZone(parsed.data.timeZone),
      label: deviceLabel(request.headers.get("user-agent")),
    })
    const code = randomBytes(16).toString("base64url")
    const expiresAt = new Date(Date.now() + CODE_TTL_MS)
    await createLinkCode({ profileId: profile.id, codeHash: hashLinkCode(code), expiresAt })
    return NextResponse.json({
      ok: true,
      link: `https://t.me/${username}?start=${code}`,
      expiresAt: expiresAt.toISOString(),
      profile: await profileView(profile),
    })
  }

  const profile = await currentProfile()
  if (!profile) return badRequest("There is no link request to answer.")
  if (parsed.data.action === "confirm") {
    const link = await confirmLink(profile.id)
    if (!link) {
      return NextResponse.json(
        { ok: false, error: "The link request has expired. Start again." },
        { status: 409 },
      )
    }
    await sendAlertMessage(
      link.chat_id,
      "Linked. This chat now gets your alerts from Enjin Governance. Send /settings to choose what, /stop to pause.",
    )
  } else {
    await dropLinkCodes(profile.id)
  }
  return NextResponse.json({ ok: true, profile: await profileView(profile) })
})

/** Disconnect: the only way a link is removed. */
export const DELETE = alertRoute(RATE_LIMITS.alertsWrite, async () => {
  const profile = await currentProfile()
  if (profile) {
    await deleteTelegram(profile.id)
    await dropLinkCodes(profile.id)
  }
  return NextResponse.json({ ok: true, profile: await profileView(profile) })
})
