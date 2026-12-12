/**
 * The browser side of push: ask, register the service worker, subscribe.
 * Kept apart from the components so the order of the steps is in one place.
 */

/** A VAPID public key (base64url) as the bytes `pushManager.subscribe` wants. */
function applicationServerKey(base64url: string): Uint8Array<ArrayBuffer> {
  const padded = base64url.replace(/-/g, "+").replace(/_/g, "/").padEnd(
    Math.ceil(base64url.length / 4) * 4,
    "=",
  )
  const raw = atob(padded)
  const bytes = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i)
  return bytes
}

export type PushPermission = "granted" | "denied" | "default"

export function pushPermission(): PushPermission {
  return typeof Notification === "undefined" ? "default" : Notification.permission
}

/** This browser's push subscription, if it has one. */
export async function currentSubscription(): Promise<PushSubscription | null> {
  if (!("serviceWorker" in navigator)) return null
  const registration = await navigator.serviceWorker.getRegistration("/")
  return (await registration?.pushManager.getSubscription()) ?? null
}

/**
 * Ask for permission and subscribe. Must be called from a tap: iOS only
 * shows the permission dialog in answer to one. Returns null when the
 * person said no.
 */
export async function subscribeToPush(publicKey: string): Promise<PushSubscription | null> {
  const permission = await Notification.requestPermission()
  if (permission !== "granted") return null
  const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" })
  await navigator.serviceWorker.ready
  const existing = await registration.pushManager.getSubscription()
  if (existing) return existing
  return registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: applicationServerKey(publicKey),
  })
}

export async function unsubscribeFromPush(): Promise<void> {
  await (await currentSubscription())?.unsubscribe()
}
