/**
 * The alert profile of the browser that asks.
 *
 * A profile needs no account. It is opened by a random secret kept in an
 * HttpOnly cookie; the database only has its sha256. The cookie reads and
 * changes that profile's alert settings and nothing else: it is not a
 * wallet session and opens no other route.
 */

import "server-only"
import { createHash, randomBytes } from "node:crypto"
import { cookies } from "next/headers"
import {
  createProfile,
  getProfileByDevice,
  insertDevice,
  type AlertProfileRow,
} from "@/lib/db/alerts"

export const ALERT_COOKIE = "enjin-governance:alerts"
/** A year; every visit renews it. */
const COOKIE_MAX_AGE_S = 365 * 24 * 60 * 60

export const hashSecret = (secret: string): string =>
  createHash("sha256").update(secret).digest("hex")

export const freshSecret = (): string => randomBytes(32).toString("hex")

/** The profile this browser's cookie opens, or null. */
export async function currentProfile(): Promise<AlertProfileRow | null> {
  const secret = (await cookies()).get(ALERT_COOKIE)?.value
  if (!secret || !/^[0-9a-f]{64}$/.test(secret)) return null
  return getProfileByDevice(hashSecret(secret))
}

/** The current profile, or a new one with its cookie set on the response. */
export async function ensureProfile(a: {
  timeZone: string
  label: string
}): Promise<AlertProfileRow> {
  const existing = await currentProfile()
  if (existing) return existing
  const profile = await createProfile(a.timeZone)
  const secret = freshSecret()
  await insertDevice({ tokenHash: hashSecret(secret), profileId: profile.id, label: a.label })
  ;(await cookies()).set({
    name: ALERT_COOKIE,
    value: secret,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: COOKIE_MAX_AGE_S,
  })
  return profile
}

export async function clearProfileCookie(): Promise<void> {
  ;(await cookies()).delete(ALERT_COOKIE)
}

/** "Chrome on Android", from the user agent; never more than that. */
export function deviceLabel(userAgent: string | null): string {
  const ua = userAgent ?? ""
  const os = /iPhone|iPad|iPod/.test(ua)
    ? "iPhone or iPad"
    : /Android/.test(ua)
      ? "Android"
      : /Mac OS X/.test(ua)
        ? "Mac"
        : /Windows/.test(ua)
          ? "Windows"
          : /Linux/.test(ua)
            ? "Linux"
            : "this device"
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /Firefox\/|FxiOS/.test(ua)
      ? "Firefox"
      : /Chrome\/|CriOS/.test(ua)
        ? "Chrome"
        : /Safari\//.test(ua)
          ? "Safari"
          : "Browser"
  return `${browser} on ${os}`
}
