"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { CheckCircle2, Info, Monitor, Smartphone } from "lucide-react"
import { Nav } from "@/components/layout/nav"
import { Footer } from "@/components/layout/footer"
import { InstallButton, IosSteps, StepNumber } from "@/components/alerts/install-card"
import type { Platform } from "@/lib/pwa/device"
import { useDevice, useInstall } from "@/lib/pwa/use-install"
import { ALERTS_ON } from "@/lib/query/hooks/use-alerts"
import { cn } from "@/lib/utils"

const TABS: { id: Platform; label: string; icon: typeof Smartphone }[] = [
  { id: "ios", label: "iPhone and iPad", icon: Smartphone },
  { id: "android", label: "Android", icon: Smartphone },
  { id: "desktop", label: "Computer", icon: Monitor },
]

const card = "rounded-2xl bg-card border border-border p-5 sm:p-6"

function Steps({ items }: { items: React.ReactNode[] }) {
  return (
    <ol className="space-y-2.5 text-sm text-foreground">
      {items.map((item, i) => (
        <li key={i} className="flex items-start gap-3">
          <StepNumber n={i + 1} />
          <span>{item}</span>
        </li>
      ))}
    </ol>
  )
}

const b = (text: string) => <span className="font-medium">{text}</span>

const FAQ: { q: string; a: string }[] = [
  {
    q: "What does installing really do?",
    a: "It puts the website on your Home Screen or among your apps, with its own icon and a window without the browser's bars. It is still the same website: nothing comes from an app store, and no pages are stored on the device, so you always see the current version.",
  },
  {
    q: "Do I need the app to get alerts?",
    a: "No. The bell on the site works everywhere, and Telegram alerts work in any browser. The app matters for push on iPhone and iPad, where push only works for a site that was added to the Home Screen (iOS 16.4 or newer).",
  },
  {
    q: "Will my wallet work in the app?",
    a: "It should work as on the website: connecting with the Enjin Wallet app or WalletConnect opens your wallet and brings you back. Browser-extension wallets only exist in a desktop browser, so there you stay in the browser tab for signing.",
  },
  {
    q: "Why does the app on my iPhone start without my settings?",
    a: "On iPhone the Home Screen app keeps its own storage, apart from Safari. Set up alerts once inside the app, or link your wallet there to bring the alerts of your other devices along.",
  },
  {
    q: "How do I remove it?",
    a: "Like any app: press and hold the icon and choose to remove it, or uninstall it from the window's menu on a computer. To delete the alert data the site keeps, use Delete my alert data in Account, Notifications.",
  },
]

export default function InstallPage() {
  const device = useDevice()
  const { canPrompt, justInstalled } = useInstall()
  const [tab, setTab] = useState<Platform>("ios")
  // Start on the visitor's own device once it is known.
  useEffect(() => {
    if (device) setTab(device.platform)
  }, [device])

  const installed = device?.standalone || justInstalled

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <Nav />
      <main className="pt-24 pb-24 px-4 sm:px-6 lg:px-8 flex-1">
        <div className="max-w-2xl mx-auto space-y-6">
          <header>
            <h1 className="text-2xl font-semibold text-foreground">Install the app</h1>
            <p className="text-sm text-muted-foreground mt-1 leading-relaxed">
              Enjin Governance on your phone or computer: the same website with its own icon and
              window. It takes under a minute and needs no app store.
            </p>
          </header>

          {installed && (
            <div className="rounded-xl bg-green-500/5 border border-green-500/30 p-4 flex items-start gap-3">
              <CheckCircle2 className="w-4 h-4 text-green-500 flex-shrink-0 mt-0.5" />
              <p className="text-sm text-foreground leading-relaxed">
                {device?.standalone
                  ? "You are using the installed app. Nothing more to do here."
                  : "Installed. Look for Enjin Gov among your apps."}
                {ALERTS_ON && (
                  <>
                    {" "}
                    Next:{" "}
                    <Link href="/account/notifications" className="text-primary-text hover:underline">
                      turn on alerts
                    </Link>
                    .
                  </>
                )}
              </p>
            </div>
          )}

          {device?.inApp && !installed && (
            <div className="rounded-xl bg-amber-500/5 border border-amber-500/30 p-4 flex items-start gap-3">
              <Info className="w-4 h-4 text-amber-500 flex-shrink-0 mt-0.5" />
              <div className="text-sm text-foreground leading-relaxed">
                <p className="font-medium">This page is open inside {device.inApp}</p>
                <p className="mt-1 text-muted-foreground">
                  Its built-in browser cannot install apps. Open the menu of this window (often
                  three dots in a corner), choose to open the page in{" "}
                  {device.platform === "ios" ? "Safari" : "your browser"}, and follow the steps
                  there.
                </p>
              </div>
            </div>
          )}

          {canPrompt && !installed && (
            <section className={cn(card, "flex flex-wrap items-center justify-between gap-4")}>
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-foreground">Your browser can install it now</h2>
                <p className="text-xs text-muted-foreground mt-1">One tap, then confirm.</p>
              </div>
              <InstallButton />
            </section>
          )}

          <section className={card}>
            <div role="tablist" aria-label="Your device" className="flex flex-wrap gap-2">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  id={`install-tab-${t.id}`}
                  aria-selected={tab === t.id}
                  aria-controls={`install-panel-${t.id}`}
                  onClick={() => setTab(t.id)}
                  className={cn(
                    "inline-flex items-center gap-2 min-h-11 px-4 rounded-full border text-sm font-medium transition-colors",
                    tab === t.id
                      ? "bg-primary/10 border-purple-border text-foreground"
                      : "border-border text-muted-foreground hover:text-foreground",
                  )}
                >
                  <t.icon className="w-4 h-4" />
                  {t.label}
                  {device?.platform === t.id && (
                    <span className="text-[11px] text-primary-text">Your device</span>
                  )}
                </button>
              ))}
            </div>

            <div
              role="tabpanel"
              id={`install-panel-${tab}`}
              aria-labelledby={`install-tab-${tab}`}
              className="mt-6 space-y-5"
            >
              {tab === "ios" && (
                <>
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    Use Safari. Other browsers on iPhone may not offer Add to Home Screen.
                  </p>
                  <IosSteps />
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    On newer iOS versions the Share button can sit behind a button with three
                    dots, and the list may need a tap on More before Add to Home Screen appears.
                    Push on iPhone and iPad needs iOS 16.4 or newer.
                  </p>
                </>
              )}
              {tab === "android" && (
                <>
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    In Chrome, an Install button appears at the top of this page when the browser
                    is ready. Without it:
                  </p>
                  <Steps
                    items={[
                      <>Open the browser menu (three dots, top right).</>,
                      <>
                        Choose {b("Add to Home screen")} or {b("Install app")}.
                      </>,
                      <>Confirm with {b("Install")}. The icon appears among your apps.</>,
                    ]}
                  />
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Samsung Internet and Edge have the same entry in their menus.
                  </p>
                </>
              )}
              {tab === "desktop" && (
                <>
                  <div>
                    <h3 className="text-sm font-medium text-foreground">Chrome and Edge</h3>
                    <div className="mt-2.5">
                      <Steps
                        items={[
                          <>
                            Click the install icon at the right end of the address bar, or open
                            the menu and choose {b("Install Enjin Governance")}.
                          </>,
                          <>Confirm with {b("Install")}. The app opens in its own window.</>,
                        ]}
                      />
                    </div>
                  </div>
                  <div>
                    <h3 className="text-sm font-medium text-foreground">Safari on a Mac</h3>
                    <div className="mt-2.5">
                      <Steps
                        items={[
                          <>
                            Open the {b("File")} menu and choose {b("Add to Dock")}.
                          </>,
                          <>Confirm with {b("Add")}. Needs macOS 14 Sonoma or newer.</>,
                        ]}
                      />
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Firefox on a computer does not install websites. The site and its alerts work
                    there in a normal tab.
                  </p>
                </>
              )}
            </div>
          </section>

          <section className={card}>
            <h2 className="text-sm font-semibold text-foreground">Good to know</h2>
            <dl className="mt-2 divide-y divide-border">
              {FAQ.map((item) => (
                <div key={item.q} className="py-3.5">
                  <dt className="text-sm text-foreground">{item.q}</dt>
                  <dd className="mt-1 text-xs text-muted-foreground leading-relaxed">{item.a}</dd>
                </div>
              ))}
            </dl>
          </section>

          {ALERTS_ON && !installed && (
            <p className="text-sm text-muted-foreground">
              Installed?{" "}
              <Link href="/account/notifications" className="text-primary-text hover:underline">
                Turn on alerts in Account, Notifications
              </Link>
              .
            </p>
          )}
        </div>
      </main>
      <Footer />
    </div>
  )
}
