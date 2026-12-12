"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { formatDistanceToNowStrict } from "date-fns"
import { Bell, BellOff, Settings2 } from "lucide-react"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import {
  useAlertProfile,
  useInbox,
  useMarkInboxRead,
  type InboxItem,
} from "@/lib/query/hooks/use-alerts"
import { cn } from "@/lib/utils"

type BadgeNavigator = Navigator & {
  setAppBadge?: (count?: number) => Promise<void>
  clearAppBadge?: () => Promise<void>
}

/**
 * The bell in the header: the latest alerts of this browser's profile.
 * Renders nothing while alerts are switched off or not set up, so the
 * header looks as it did before.
 */
export function NotificationBell() {
  const profile = useAlertProfile()
  const available = profile.data != null
  const inbox = useInbox(available && profile.data!.exists)
  const markRead = useMarkInboxRead()
  const [open, setOpen] = useState(false)
  const unread = inbox.data?.unread ?? 0

  // The installed app shows the unread count on its icon where the system
  // supports it.
  useEffect(() => {
    const nav = navigator as BadgeNavigator
    if (!available || !nav.setAppBadge) return
    void (unread > 0 ? nav.setAppBadge(unread) : nav.clearAppBadge?.())?.catch(() => {})
  }, [available, unread])

  if (!available) return null

  const items = inbox.data?.items ?? []
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        // Closing the list is what marks it read: the dots stay while it is open.
        if (!next && unread > 0) markRead.mutate()
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          className="relative inline-flex items-center justify-center w-11 h-11 md:w-10 md:h-10 rounded-lg text-muted-foreground hover:text-foreground hover:bg-surface-1 transition-colors"
          aria-label={unread > 0 ? `Alerts, ${unread} unread` : "Alerts"}
        >
          <Bell className="w-5 h-5" />
          {unread > 0 && (
            <span
              aria-hidden
              className="absolute top-1.5 right-1.5 min-w-4 h-4 px-1 rounded-full bg-primary text-primary-foreground text-[10px] font-semibold leading-4 text-center"
            >
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={8}
        className="w-[calc(100vw-1.5rem)] sm:w-96 p-0 overflow-hidden"
      >
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-border">
          <h2 className="text-sm font-semibold text-foreground">Alerts</h2>
          <Link
            href="/account/notifications"
            onClick={() => setOpen(false)}
            className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
          >
            <Settings2 className="w-3.5 h-3.5" />
            Settings
          </Link>
        </div>

        {items.length === 0 ? (
          <div className="px-6 py-10 text-center">
            <BellOff className="w-6 h-6 mx-auto text-muted-foreground" />
            <p className="mt-3 text-sm font-medium text-foreground">No alerts yet</p>
            <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
              Open a referendum and press Alerts to follow it, or choose what you want to hear
              about in the settings.
            </p>
            <Link
              href="/account/notifications"
              onClick={() => setOpen(false)}
              className="mt-4 inline-flex items-center justify-center min-h-11 px-4 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-purple-dim transition-colors"
            >
              Set up alerts
            </Link>
          </div>
        ) : (
          <ul className="max-h-[min(28rem,70vh)] overflow-y-auto divide-y divide-border">
            {items.map((item) => (
              <BellItem key={item.id} item={item} onOpen={() => setOpen(false)} />
            ))}
          </ul>
        )}

        {items.length > 0 && (
          <p className="px-4 py-2.5 border-t border-border text-[11px] text-muted-foreground">
            Kept for 30 days. Closing this list marks everything as read.
          </p>
        )}
      </PopoverContent>
    </Popover>
  )
}

function BellItem({ item, onOpen }: { item: InboxItem; onOpen: () => void }) {
  return (
    <li>
      <Link
        href={item.path}
        onClick={onOpen}
        className="flex gap-3 px-4 py-3 hover:bg-surface-1 transition-colors"
      >
        <span
          aria-hidden
          className={cn(
            "mt-1.5 w-2 h-2 rounded-full flex-shrink-0",
            item.read ? "bg-transparent" : "bg-primary",
          )}
        />
        <span className="min-w-0 flex-1">
          <span
            className={cn(
              "block text-sm leading-snug",
              item.read ? "text-muted-foreground" : "text-foreground font-medium",
            )}
          >
            {item.title}
            {!item.read && <span className="sr-only"> (unread)</span>}
          </span>
          <span className="mt-0.5 block text-xs text-muted-foreground leading-snug line-clamp-2 whitespace-pre-line">
            {item.body}
          </span>
          <span className="mt-1 block text-[11px] text-muted-foreground">
            {formatDistanceToNowStrict(new Date(item.createdAt), { addSuffix: true })}
          </span>
        </span>
      </Link>
    </li>
  )
}
