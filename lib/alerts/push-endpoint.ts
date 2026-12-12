/**
 * Which push subscriptions the server accepts.
 *
 * A subscription's endpoint is a URL the server will later POST to, so it
 * must not be free text: only HTTPS on the push services of the browser
 * vendors. Anything else is refused before it is stored (no request ever
 * goes to an internal address someone typed into the API).
 *
 * Pure.
 */

import { z } from "zod"

/** Apple, Google, Mozilla and Microsoft push services. */
const PUSH_HOSTS: readonly RegExp[] = [
  /^fcm\.googleapis\.com$/,
  /^[a-z0-9-]+\.push\.apple\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^[a-z0-9-]+\.notify\.windows\.com$/,
]

export function isAllowedPushEndpoint(endpoint: string): boolean {
  let url: URL
  try {
    url = new URL(endpoint)
  } catch {
    return false
  }
  if (url.protocol !== "https:" || url.port !== "" || url.username || url.password) return false
  return PUSH_HOSTS.some((host) => host.test(url.hostname))
}

const base64url = z.string().regex(/^[A-Za-z0-9_-]+$/)

/** What `PushSubscription.toJSON()` gives, checked. */
export const pushSubscriptionSchema = z.object({
  endpoint: z.string().max(2048).refine(isAllowedPushEndpoint, "Not a browser push service"),
  keys: z.object({
    p256dh: base64url.min(80).max(100),
    auth: base64url.min(16).max(32),
  }),
})
