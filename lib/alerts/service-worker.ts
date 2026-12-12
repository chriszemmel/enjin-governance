/**
 * The service worker's source, as text (app/sw.js/route.ts serves it).
 *
 * It caches no pages: every page comes fresh from the network, so there is
 * never a stale version to get stuck on. It exists for push: show the
 * alert, set the app badge, open the right page on a tap, and report a
 * test alert back.
 *
 * `KILL_WORKER` is served instead while alerts are switched off: it
 * unregisters itself, so a browser that has the worker drops it the next
 * time it checks.
 */

export const ALERT_WORKER = `// Enjin Governance alerts
self.addEventListener("install", () => self.skipWaiting())
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()))

self.addEventListener("push", (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = {}
  }
  const title = typeof data.title === "string" && data.title ? data.title : "Enjin Governance"
  const work = [
    // Always show something: a push without a notification makes iOS
    // withdraw the permission.
    self.registration.showNotification(title, {
      body: typeof data.body === "string" ? data.body : "",
      tag: typeof data.tag === "string" ? data.tag : undefined,
      icon: "/icons/icon-192.png",
      badge: "/icons/badge-96.png",
      data: { path: typeof data.path === "string" ? data.path : "/" },
    }),
  ]
  if (typeof data.badge === "number" && self.navigator.setAppBadge) {
    work.push(self.navigator.setAppBadge(data.badge).catch(() => {}))
  }
  if (typeof data.receipt === "string") {
    work.push(
      fetch("/api/notify/push/receipt", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ receipt: data.receipt }),
      }).catch(() => {}),
    )
  }
  event.waitUntil(Promise.all(work))
})

self.addEventListener("notificationclick", (event) => {
  event.notification.close()
  const path = (event.notification.data && event.notification.data.path) || "/"
  // Same-site paths only.
  const target = new URL(path.startsWith("/") ? path : "/", self.location.origin).href
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      for (const client of windows) {
        if ("focus" in client) {
          if ("navigate" in client) client.navigate(target).catch(() => {})
          return client.focus()
        }
      }
      return self.clients.openWindow(target)
    }),
  )
})

// The browser replaced the subscription: tell the open page to register the new one.
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    self.clients.matchAll({ type: "window" }).then((windows) => {
      for (const client of windows) client.postMessage({ type: "push-subscription-changed" })
    }),
  )
})
`

export const KILL_WORKER = `// Alerts are switched off: this worker removes itself.
self.addEventListener("install", () => self.skipWaiting())
self.addEventListener("activate", (event) => {
  event.waitUntil(self.registration.unregister())
})
`
