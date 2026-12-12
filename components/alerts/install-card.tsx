"use client"

import Link from "next/link"
import { CheckCircle2, Download, Share, SquarePlus } from "lucide-react"
import { toast } from "sonner"
import { useDevice, useInstall } from "@/lib/pwa/use-install"

/** The numbered steps for Safari on iPhone and iPad, shared with the install guide. */
export function IosSteps() {
  return (
    <ol className="space-y-2.5 text-sm text-foreground">
      <li className="flex items-start gap-3">
        <StepNumber n={1} />
        <span>
          Tap <Share className="inline w-4 h-4 -mt-0.5 mx-0.5" aria-hidden />
          <span className="font-medium">Share</span> in Safari&apos;s toolbar.
        </span>
      </li>
      <li className="flex items-start gap-3">
        <StepNumber n={2} />
        <span>
          Scroll down and choose{" "}
          <SquarePlus className="inline w-4 h-4 -mt-0.5 mx-0.5" aria-hidden />
          <span className="font-medium">Add to Home Screen</span>.
        </span>
      </li>
      <li className="flex items-start gap-3">
        <StepNumber n={3} />
        <span>
          Tap <span className="font-medium">Add</span>, then open Enjin Gov from your Home Screen.
        </span>
      </li>
    </ol>
  )
}

export function StepNumber({ n }: { n: number }) {
  return (
    <span
      aria-hidden
      className="flex-shrink-0 w-6 h-6 rounded-full bg-primary/15 text-primary-text text-xs font-semibold inline-flex items-center justify-center"
    >
      {n}
    </span>
  )
}

/** The Install button of browsers that offer one (Chrome, Edge, Android). */
export function InstallButton({ className }: { className?: string }) {
  const { canPrompt, install } = useInstall()
  if (!canPrompt) return null
  return (
    <button
      type="button"
      onClick={async () => {
        if ((await install()) === "accepted") toast.success("Installed. Look for Enjin Gov among your apps.")
      }}
      className={
        className ??
        "inline-flex items-center justify-center gap-2 min-h-11 px-4 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-purple-dim transition-colors"
      }
    >
      <Download className="w-4 h-4" />
      Install the app
    </button>
  )
}

/**
 * The install card in Account > Notifications: one state per situation,
 * each with exactly one next step.
 */
export function InstallCard() {
  const device = useDevice()
  const { canPrompt, justInstalled } = useInstall()

  let body: React.ReactNode
  if (!device) {
    body = <div className="h-11 rounded-lg bg-surface-2 animate-pulse" />
  } else if (device.standalone || justInstalled) {
    body = (
      <p className="flex items-center gap-2 text-sm text-foreground">
        <CheckCircle2 className="w-4 h-4 text-green-500 flex-shrink-0" />
        {device.standalone ? "You are using the installed app." : "Installed on this device."}
      </p>
    )
  } else if (device.inApp) {
    body = (
      <p className="text-sm text-muted-foreground leading-relaxed">
        This page is open inside {device.inApp}. Its built-in browser cannot install apps. Open
        the page in {device.platform === "ios" ? "Safari" : "your own browser"} first: use the
        menu of this window and choose to open it in the browser.
      </p>
    )
  } else if (canPrompt) {
    body = (
      <div className="flex flex-wrap items-center gap-3">
        <InstallButton />
        <span className="text-xs text-muted-foreground">One tap. Nothing is downloaded from a store.</span>
      </div>
    )
  } else if (device.platform === "ios" && device.iosSafari) {
    body = <IosSteps />
  } else if (device.platform === "ios") {
    body = (
      <p className="text-sm text-muted-foreground leading-relaxed">
        On iPhone and iPad, open this page in Safari to add it to your Home Screen. The guide
        shows the three steps.
      </p>
    )
  } else {
    body = (
      <p className="text-sm text-muted-foreground leading-relaxed">
        Your browser did not offer an install button here. The guide shows where to find it in
        Chrome, Edge and Safari.
      </p>
    )
  }

  return (
    <section className="rounded-2xl bg-card border border-border p-5 sm:p-6 space-y-4">
      <div>
        <h2 className="text-sm font-semibold text-foreground">Install the app</h2>
        <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
          The same website with its own icon and window.
          {device?.platform === "ios" && " On iPhone and iPad it is also what makes push possible."}
        </p>
      </div>
      {body}
      <Link href="/install" className="inline-block text-xs text-primary-text hover:underline">
        How installing works, step by step
      </Link>
    </section>
  )
}
