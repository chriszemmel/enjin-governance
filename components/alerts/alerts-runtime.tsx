"use client"

import { useEffect } from "react"
import { ALERTS_ON } from "@/lib/query/hooks/use-alerts"

/**
 * Mounted once in the root layout. Keeps a registered service worker
 * current and re-registers this browser's push subscription when the
 * browser replaced it. It never registers a worker on its own: that only
 * happens when someone turns on push.
 */
export function AlertsRuntime() {
  useEffect(() => {
    if (!ALERTS_ON || !("serviceWorker" in navigator)) return
    void navigator.serviceWorker
      .getRegistration("/")
      .then((registration) => registration?.update())
      .catch(() => {})

    const onMessage = (event: MessageEvent) => {
      if ((event.data as { type?: string } | null)?.type !== "push-subscription-changed") return
      void (async () => {
        const registration = await navigator.serviceWorker.getRegistration("/")
        const subscription = await registration?.pushManager.getSubscription()
        if (!subscription) return
        await fetch("/api/notify/push", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ subscription: subscription.toJSON() }),
        })
      })().catch(() => {})
    }
    navigator.serviceWorker.addEventListener("message", onMessage)
    return () => navigator.serviceWorker.removeEventListener("message", onMessage)
  }, [])
  return null
}
