import { alertsEnabled } from "@/lib/alerts/config"
import { ALERT_WORKER, KILL_WORKER } from "@/lib/alerts/service-worker"

/**
 * /sw.js, from a route and never cached, so a browser always gets the
 * current worker and a bad one cannot stay. With alerts off it serves a
 * worker that unregisters itself: the kill switch.
 */
export function GET(): Response {
  return new Response(alertsEnabled() ? ALERT_WORKER : KILL_WORKER, {
    headers: {
      "Content-Type": "text/javascript; charset=utf-8",
      "Cache-Control": "no-store",
      "Service-Worker-Allowed": "/",
    },
  })
}
