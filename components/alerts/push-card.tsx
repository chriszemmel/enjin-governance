"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { Check, CircleDashed, Loader2, Smartphone, X } from "lucide-react"
import { toast } from "sonner"
import type { ProfileView } from "@/lib/alerts/view"
import {
  currentSubscription,
  pushPermission,
  subscribeToPush,
  unsubscribeFromPush,
  type PushPermission,
} from "@/lib/pwa/push-client"
import type { DeviceInfo } from "@/lib/pwa/device"
import { useAlertProfile, usePushDevices } from "@/lib/query/hooks/use-alerts"
import { cn } from "@/lib/utils"

type Check = "pending" | "running" | "ok" | "failed"
type Checks = { permission: Check; registered: Check; accepted: Check; arrived: Check }
const IDLE: Checks = { permission: "pending", registered: "pending", accepted: "pending", arrived: "pending" }

const CHECK_LABELS: Record<keyof Checks, string> = {
  permission: "Permission is granted on this device",
  registered: "This device is registered for alerts",
  accepted: "The push service accepted a test alert",
  arrived: "The test alert arrived on this device",
}

/**
 * Push on this device. "On" is only claimed after four checks, the last
 * one being the device itself reporting that a test alert arrived; a check
 * that fails says which one it was.
 */
export function PushCard({ profile, device }: { profile: ProfileView; device: DeviceInfo | null }) {
  const push = usePushDevices()
  const [permission, setPermission] = useState<PushPermission>("default")
  const [tail, setTail] = useState<string | null>(null)
  const [checks, setChecks] = useState<Checks | null>(null)
  // While a test is on its way, look for the device's own report.
  const waiting = checks?.arrived === "running"
  const polled = useAlertProfile({ poll: waiting })
  const devices = (polled.data ?? profile).push.devices
  const mine = tail ? devices.find((d) => d.endpointTail === tail) : undefined

  useEffect(() => {
    setPermission(pushPermission())
    void currentSubscription()
      .then((sub) => setTail(sub ? sub.endpoint.slice(-16) : null))
      .catch(() => setTail(null))
  }, [])

  useEffect(() => {
    if (waiting && mine?.verified) setChecks((c) => (c ? { ...c, arrived: "ok" } : c))
  }, [waiting, mine?.verified])
  useEffect(() => {
    if (!waiting) return
    const timer = setTimeout(
      () => setChecks((c) => (c?.arrived === "running" ? { ...c, arrived: "failed" } : c)),
      20_000,
    )
    return () => clearTimeout(timer)
  }, [waiting])

  const turnOn = async () => {
    setChecks({ ...IDLE, permission: "running" })
    try {
      const sub = await subscribeToPush(profile.push.publicKey)
      setPermission(pushPermission())
      if (!sub) return setChecks({ ...IDLE, permission: "failed" })
      setChecks({ ...IDLE, permission: "ok", registered: "running" })
      const saved = await push.register.mutateAsync(sub.toJSON())
      setTail(sub.endpoint.slice(-16))
      setChecks({ ...IDLE, permission: "ok", registered: "ok", accepted: "running" })
      const test = await push.test.mutateAsync(saved.id)
      setChecks({
        permission: "ok",
        registered: "ok",
        accepted: test.accepted ? "ok" : "failed",
        arrived: test.accepted ? "running" : "pending",
      })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Push could not be switched on.")
      setChecks((c) =>
        c
          ? (Object.fromEntries(
              Object.entries(c).map(([k, v]) => [k, v === "running" ? "failed" : v]),
            ) as Checks)
          : c,
      )
    }
  }

  const turnOff = async () => {
    try {
      await unsubscribeFromPush()
      if (mine) await push.remove.mutateAsync(mine.id)
      setTail(null)
      setChecks(null)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Push could not be switched off.")
    }
  }

  const busy = push.register.isPending || push.test.isPending || push.remove.isPending
  const on = !!mine

  let status: React.ReactNode
  if (!device) {
    status = <div className="h-11 rounded-lg bg-surface-2 animate-pulse" />
  } else if (device.push === "needs-install") {
    status = (
      <p className="text-sm text-muted-foreground leading-relaxed">
        On iPhone and iPad, push works in the app on your Home Screen (iOS 16.4 or newer), not in
        a browser tab. Install the app above, open it from the Home Screen and come back to this
        page there.
      </p>
    )
  } else if (device.push === "unsupported") {
    status = (
      <p className="text-sm text-muted-foreground leading-relaxed">
        {device.inApp
          ? `The browser inside ${device.inApp} cannot receive push. Open this page in your own browser.`
          : "This browser cannot receive push. Telegram works in any browser."}
      </p>
    )
  } else if (permission === "denied" && !on) {
    status = (
      <div className="rounded-xl bg-amber-500/5 border border-amber-500/30 p-4">
        <p className="text-sm font-medium text-foreground">Push is blocked for this site</p>
        <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
          You or your browser said no earlier, so the site may not ask again. Open the site
          settings (the icon left of the address, or the app&apos;s settings on a phone), set
          Notifications to Allow, then press Turn on push again.
        </p>
      </div>
    )
  } else {
    status = (
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={on ? turnOff : turnOn}
          disabled={busy || checks?.permission === "running"}
          className={cn(
            "inline-flex items-center justify-center gap-2 min-h-11 px-4 rounded-lg text-sm font-medium transition-colors disabled:opacity-60",
            on
              ? "bg-surface-2 border border-border text-foreground hover:border-purple-border"
              : "bg-primary text-primary-foreground hover:bg-purple-dim",
          )}
        >
          {busy && <Loader2 className="w-4 h-4 animate-spin" />}
          {on ? "Turn off push on this device" : "Turn on push"}
        </button>
        {on && !checks && (
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setChecks({ permission: "ok", registered: "ok", accepted: "running", arrived: "pending" })
              try {
                const test = await push.test.mutateAsync(mine.id)
                setChecks({
                  permission: "ok",
                  registered: "ok",
                  accepted: test.accepted ? "ok" : "failed",
                  arrived: test.accepted ? "running" : "pending",
                })
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "The test could not be sent.")
                setChecks(null)
              }
            }}
            className="inline-flex items-center justify-center min-h-11 px-4 rounded-lg text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            Send a test alert
          </button>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <ChannelHeader
        icon={<Smartphone className="w-4 h-4" />}
        title="Push on this device"
        state={on ? "On" : "Off"}
        on={on}
        hint="Arrives with the site closed. Usually within 5 minutes of the event."
      />
      {status}

      {checks && (
        <ul className="rounded-xl bg-surface-1 border border-border p-4 space-y-2.5" aria-live="polite">
          {(Object.keys(CHECK_LABELS) as (keyof Checks)[]).map((key) => (
            <li key={key} className="flex items-center gap-2.5 text-sm">
              <CheckIcon state={checks[key]} />
              <span className={checks[key] === "pending" ? "text-muted-foreground" : "text-foreground"}>
                {CHECK_LABELS[key]}
              </span>
            </li>
          ))}
          {checks.arrived === "ok" && (
            <li className="pt-1 text-xs text-muted-foreground">
              Push works. The test took about a second; real alerts follow the chain and usually
              arrive within 5 minutes.
            </li>
          )}
          {checks.arrived === "failed" && (
            <li className="pt-1 text-xs text-muted-foreground leading-relaxed">
              The alert was sent but this device did not report it within 20 seconds. Check that
              notifications are allowed for this app in the system settings and that Focus or Do
              Not Disturb is off, then send the test again.
            </li>
          )}
          {checks.permission === "failed" && (
            <li className="pt-1 text-xs text-muted-foreground">
              Without permission nothing can be sent. You can allow it later in the site settings.
            </li>
          )}
        </ul>
      )}

      {devices.length > 0 && (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {devices.map((d) => (
            <li key={d.id} className="flex items-center gap-3 px-4 py-3">
              <span className="min-w-0 flex-1">
                <span className="block text-sm text-foreground truncate">
                  {d.label}
                  {d.id === mine?.id && (
                    <span className="ml-2 text-[11px] text-primary-text font-medium">This device</span>
                  )}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {d.lastOkAt
                    ? `Last reached ${new Date(d.lastOkAt).toLocaleDateString()}`
                    : "Not reached yet"}
                </span>
              </span>
              {d.id !== mine?.id && (
                <button
                  type="button"
                  onClick={() => push.remove.mutate(d.id)}
                  disabled={busy}
                  className="inline-flex items-center justify-center min-h-11 px-3 text-xs text-muted-foreground hover:text-foreground transition-colors"
                  aria-label={`Remove ${d.label}`}
                >
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {device?.push === "needs-install" && (
        <Link href="/install" className="inline-block text-xs text-primary-text hover:underline">
          Show me how to install
        </Link>
      )}
    </div>
  )
}

function CheckIcon({ state }: { state: Check }) {
  if (state === "ok") return <Check className="w-4 h-4 text-green-500 flex-shrink-0" aria-label="Done" />
  if (state === "failed") return <X className="w-4 h-4 text-destructive-text flex-shrink-0" aria-label="Failed" />
  if (state === "running")
    return <Loader2 className="w-4 h-4 text-primary animate-spin flex-shrink-0" aria-label="In progress" />
  return <CircleDashed className="w-4 h-4 text-muted-foreground flex-shrink-0" aria-label="Not yet" />
}

/** The title row every channel card shares. */
export function ChannelHeader({
  icon,
  title,
  state,
  on,
  hint,
}: {
  icon: React.ReactNode
  title: string
  state: string
  on: boolean
  hint: string
}) {
  return (
    <div className="flex items-start gap-3">
      <span className="mt-0.5 w-8 h-8 rounded-lg bg-surface-2 border border-border inline-flex items-center justify-center text-muted-foreground flex-shrink-0">
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-medium text-foreground">{title}</h3>
          <span
            className={cn(
              "text-[11px] font-medium px-2 py-0.5 rounded-full border",
              on
                ? "bg-green-500/10 border-green-500/30 text-green-600 dark:text-green-400"
                : "bg-surface-2 border-border text-muted-foreground",
            )}
          >
            {state}
          </span>
        </div>
        <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">{hint}</p>
      </div>
    </div>
  )
}
