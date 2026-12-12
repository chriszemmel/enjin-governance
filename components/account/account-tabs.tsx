"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { ALERTS_ON } from "@/lib/query/hooks/use-alerts"
import { cn } from "@/lib/utils"

const TABS = [
  { label: "Overview", href: "/account" },
  { label: "Notifications", href: "/account/notifications" },
]

/** The Account sub-pages. Not rendered while alerts are off: there is only one page then. */
export function AccountTabs() {
  const pathname = usePathname()
  if (!ALERTS_ON) return null
  return (
    <nav aria-label="Account sections" className="flex gap-1 border-b border-border">
      {TABS.map((tab) => {
        const active = pathname === tab.href
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex items-center min-h-11 px-4 -mb-px border-b-2 text-sm font-medium transition-colors",
              active
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {tab.label}
          </Link>
        )
      })}
    </nav>
  )
}
