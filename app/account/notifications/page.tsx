"use client"

import { BellOff } from "lucide-react"
import { Nav } from "@/components/layout/nav"
import { Footer } from "@/components/layout/footer"
import { AccountTabs } from "@/components/account/account-tabs"
import { NotificationSettings } from "@/components/alerts/notification-settings"
import { ALERTS_ON, useAlertProfile } from "@/lib/query/hooks/use-alerts"

export default function NotificationsPage() {
  const profile = useAlertProfile()
  return (
    <div className="min-h-screen bg-background flex flex-col">
      <Nav />
      <main className="pt-24 pb-24 px-4 sm:px-6 lg:px-8 flex-1">
        <div className="max-w-2xl mx-auto space-y-6">
          <header>
            <h1 className="text-2xl font-semibold text-foreground">Account</h1>
            <p className="text-sm text-muted-foreground mt-1">
              Alerts about referenda, and the app for your phone or computer. No wallet needed:
              your choices are kept for this browser.
            </p>
          </header>
          <AccountTabs />
          {profile.isPending && ALERTS_ON ? (
            <div className="space-y-6" aria-busy="true">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-40 rounded-2xl bg-card border border-border animate-pulse" />
              ))}
            </div>
          ) : profile.data ? (
            <NotificationSettings profile={profile.data} />
          ) : (
            <div className="rounded-2xl bg-card border border-border p-8 text-center">
              <BellOff className="w-6 h-6 mx-auto text-muted-foreground" />
              <p className="mt-3 text-sm font-medium text-foreground">
                {profile.isError ? "Alerts could not be loaded" : "Alerts are not available here"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {profile.isError
                  ? "Check your connection and reload the page."
                  : "They are switched off on this site for now."}
              </p>
            </div>
          )}
        </div>
      </main>
      <Footer />
    </div>
  )
}
