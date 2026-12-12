"use client"

import { useState } from "react"
import Link from "next/link"
import { Bell, BellRing } from "lucide-react"
import { toast } from "sonner"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Switch } from "@/components/ui/switch"
import {
  FOLLOW_KINDS,
  KEY_MOMENTS,
  followCount,
  type FollowKind,
  type FollowKinds,
} from "@/lib/alerts/settings"
import { useAlertProfile, useFollowReferendum } from "@/lib/query/hooks/use-alerts"
import { cn } from "@/lib/utils"
import { FOLLOW_COPY, destinations } from "./kinds"

const NONE: FollowKinds = {
  status: false,
  deadline: false,
  votes: false,
  withdrawals: false,
  comments: false,
}

/**
 * The Alerts button on a referendum: which of its events this browser
 * wants to hear about. Where each one goes (bell, push, Telegram) is set
 * once in Account > Notifications. Shown only on the network alerts cover.
 */
export function AlertsButton({ index, network }: { index: number; network: string }) {
  const profile = useAlertProfile()
  const follow = useFollowReferendum()
  const [open, setOpen] = useState(false)

  const data = profile.data
  if (!data || data.network !== network) return null

  const current = data.follows.find((f) => f.index === index)?.kinds ?? null
  const count = followCount(current)
  const has = {
    push: data.push.devices.length > 0,
    telegram: data.telegram.state === "linked",
  }

  const save = (kinds: FollowKinds | null) =>
    follow.mutate(
      { index, kinds },
      { onError: (err) => toast.error(err.message) },
    )
  const toggle = (kind: FollowKind, on: boolean) => {
    const next = { ...(current ?? NONE), [kind]: on }
    // Nothing left on: the referendum is no longer followed.
    save(followCount(next) === 0 ? null : next)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            "inline-flex items-center gap-1.5 min-h-11 sm:min-h-8 px-3 rounded-full border text-xs font-medium transition-colors",
            count > 0
              ? "bg-primary/10 border-purple-border text-foreground"
              : "bg-surface-1 border-border text-muted-foreground hover:text-foreground",
          )}
          aria-label={
            count > 0
              ? `Alerts for referendum ${index}: ${count} on`
              : `Alerts for referendum ${index}`
          }
        >
          {count > 0 ? (
            <BellRing className="w-3.5 h-3.5 text-primary" />
          ) : (
            <Bell className="w-3.5 h-3.5" />
          )}
          {count > 0 ? `Alerts: ${count} on` : "Alerts"}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" sideOffset={8} className="w-[calc(100vw-2rem)] sm:w-96 p-0">
        <div className="px-4 pt-4 pb-3">
          <h2 className="text-sm font-semibold text-foreground">Alerts for referendum #{index}</h2>
          <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
            Choose what you want to hear about. No account needed: the choice is kept for this
            browser.
          </p>
          {count === 0 && (
            <button
              type="button"
              onClick={() => save(KEY_MOMENTS)}
              disabled={follow.isPending}
              className="mt-3 w-full inline-flex items-center justify-center min-h-11 px-4 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-purple-dim transition-colors disabled:opacity-60"
            >
              Turn on key moments
            </button>
          )}
        </div>

        <ul className="border-t border-border divide-y divide-border">
          {FOLLOW_KINDS.map((kind) => {
            const id = `alert-${index}-${kind}`
            const on = current?.[kind] ?? false
            return (
              <li key={kind} className="flex items-center gap-3 px-4 py-3">
                <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
                  <span className="block text-sm text-foreground">{FOLLOW_COPY[kind]}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {on ? `Goes to: ${destinations(data.settings.rules[kind], has)}` : "Off"}
                  </span>
                </label>
                <Switch
                  id={id}
                  checked={on}
                  disabled={follow.isPending}
                  onCheckedChange={(next) => toggle(kind, next)}
                />
              </li>
            )
          })}
        </ul>

        <div className="flex items-center justify-between gap-3 px-4 py-3 border-t border-border">
          <Link
            href="/account/notifications"
            className="text-xs text-primary-text hover:underline"
            onClick={() => setOpen(false)}
          >
            Where alerts go
          </Link>
          {count > 0 && (
            <button
              type="button"
              onClick={() => save(null)}
              disabled={follow.isPending}
              className="text-xs text-muted-foreground hover:text-foreground transition-colors"
            >
              Stop alerts for #{index}
            </button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
