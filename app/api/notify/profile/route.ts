import { NextResponse } from "next/server"
import { z } from "zod"
import { getCurrentUser } from "@/lib/auth/current-user"
import { publicKeyOf } from "@/lib/chain/ss58"
import { deleteProfile, linkWallet, saveProfileSettings, unlinkWallet } from "@/lib/db/alerts"
import { alertRoute, badRequest, readJson } from "@/lib/alerts/guard"
import {
  clearProfileCookie,
  currentProfile,
  deviceLabel,
  ensureProfile,
} from "@/lib/alerts/profile"
import { readSettings, safeTimeZone, settingsSchema } from "@/lib/alerts/settings"
import { profileView } from "@/lib/alerts/view"
import { RATE_LIMITS } from "@/lib/rate-limit"

export const runtime = "nodejs"

/** This browser's alert settings. Without a profile yet: the defaults. */
export const GET = alertRoute(RATE_LIMITS.alertsRead, async () => {
  return NextResponse.json({ ok: true, profile: await profileView(await currentProfile()) })
})

const putSchema = z.object({
  settings: settingsSchema.optional(),
  timeZone: z.string().max(64).optional(),
  /** Link the signed-in wallet, or remove the link. */
  wallet: z.enum(["link", "unlink"]).optional(),
})

/**
 * Save settings. The first save creates the profile and sets its cookie.
 * Linking a wallet needs the wallet's own session: the address is the one
 * that signed in, never one the request names.
 */
export const PUT = alertRoute(RATE_LIMITS.alertsWrite, async (request) => {
  const parsed = putSchema.safeParse(await readJson(request))
  if (!parsed.success) return badRequest()
  const { settings, wallet } = parsed.data

  let profile = await ensureProfile({
    timeZone: safeTimeZone(parsed.data.timeZone),
    label: deviceLabel(request.headers.get("user-agent")),
  })
  if (settings || parsed.data.timeZone) {
    await saveProfileSettings(
      profile.id,
      settings ?? readSettings(profile.settings),
      parsed.data.timeZone ? safeTimeZone(parsed.data.timeZone) : profile.time_zone,
    )
  }
  if (wallet === "link") {
    const me = await getCurrentUser()
    if (!me) {
      return NextResponse.json(
        { ok: false, error: "Sign in with your wallet first." },
        { status: 401 },
      )
    }
    await linkWallet(profile.id, publicKeyOf(me.address))
  } else if (wallet === "unlink") {
    await unlinkWallet(profile.id)
  }
  // Linking may have joined another profile; read what the cookie opens now.
  profile = (await currentProfile()) ?? profile
  return NextResponse.json({ ok: true, profile: await profileView(profile) })
})

/** Delete my alert data: everything tied to this profile, in one step. */
export const DELETE = alertRoute(RATE_LIMITS.alertsWrite, async () => {
  const profile = await currentProfile()
  if (profile) await deleteProfile(profile.id)
  await clearProfileCookie()
  return NextResponse.json({ ok: true })
})
