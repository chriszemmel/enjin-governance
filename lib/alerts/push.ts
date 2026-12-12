/**
 * Web Push to a profile's devices.
 *
 * The VAPID key pair is made on first use and kept in alert_keys, so
 * nothing has to be configured; the public half goes to each browser when
 * it subscribes. Rotating it would orphan every subscription, so it is
 * never rotated silently.
 *
 * Sending never throws. A push service that answers 404 or 410 says the
 * subscription is gone: it is deleted. Other failures are counted.
 */

import "server-only"
import webpush from "web-push"
import { env } from "@/lib/env"
import {
  deletePushById,
  getKey,
  markPushResult,
  putKeyIfAbsent,
  type AlertPushRow,
} from "@/lib/db/alerts"
import { isAllowedPushEndpoint } from "./push-endpoint"

type Vapid = { publicKey: string; privateKey: string }

const VAPID_KEY = "push.vapid"
const PUSH_TIMEOUT_MS = 10_000
/** A push service keeps an undelivered alert this long. */
const TTL_SECONDS = 24 * 60 * 60

let cached: Vapid | null = null

export async function vapidKeys(): Promise<Vapid> {
  if (cached) return cached
  const stored = await getKey<Vapid>(VAPID_KEY)
  cached = stored ?? (await putKeyIfAbsent<Vapid>(VAPID_KEY, webpush.generateVAPIDKeys()))
  return cached
}

type PushPayload = {
  title: string
  body: string
  /** Site path opened on tap. */
  path: string
  /** Alerts with the same tag replace each other on the device. */
  tag?: string
  /** Unread count for the app icon. */
  badge?: number
  /** Single-use token a test alert carries; the device reports it back. */
  receipt?: string
}

type PushOutcome = "sent" | "gone" | "failed"

export async function sendPush(sub: AlertPushRow, payload: PushPayload): Promise<PushOutcome> {
  // Checked when stored; checked again so a row edited by hand cannot
  // point the server anywhere else.
  if (!isAllowedPushEndpoint(sub.endpoint)) {
    await deletePushById(sub.id).catch(() => {})
    return "gone"
  }
  try {
    const keys = await vapidKeys()
    await webpush.sendNotification(
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
      JSON.stringify(payload),
      {
        TTL: TTL_SECONDS,
        timeout: PUSH_TIMEOUT_MS,
        vapidDetails: {
          subject: `mailto:${env.LEGAL_CONTACT_EMAIL}`,
          publicKey: keys.publicKey,
          privateKey: keys.privateKey,
        },
      },
    )
    await markPushResult(sub.id, true).catch(() => {})
    return "sent"
  } catch (err) {
    const status = (err as { statusCode?: number } | null)?.statusCode
    if (status === 404 || status === 410) {
      await deletePushById(sub.id).catch(() => {})
      return "gone"
    }
    await markPushResult(sub.id, false).catch(() => {})
    return "failed"
  }
}
