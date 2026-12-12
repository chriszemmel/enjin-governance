"use client"

import { useEffect, useState, useSyncExternalStore } from "react"
import { readDevice, type DeviceInfo } from "./device"

/**
 * Chrome, Edge and Android browsers announce that the site can be
 * installed with a `beforeinstallprompt` event, once, often before any
 * component has mounted. It is caught here at module level and kept, so
 * the Install button works wherever it is rendered later.
 */
type InstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>
}

let deferred: InstallPromptEvent | null = null
let installedNow = false
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((l) => l())

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault()
    deferred = event as InstallPromptEvent
    notify()
  })
  window.addEventListener("appinstalled", () => {
    deferred = null
    installedNow = true
    notify()
  })
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/** This browser's device facts, null until mounted (the server cannot know them). */
export function useDevice(): DeviceInfo | null {
  const [device, setDevice] = useState<DeviceInfo | null>(null)
  useEffect(() => setDevice(readDevice()), [])
  return device
}

export function useInstall(): {
  /** The browser offered to install; `install()` opens its dialog. */
  canPrompt: boolean
  /** Installed during this visit. */
  justInstalled: boolean
  install: () => Promise<"accepted" | "dismissed" | "unavailable">
} {
  const canPrompt = useSyncExternalStore(subscribe, () => deferred !== null, () => false)
  const justInstalled = useSyncExternalStore(subscribe, () => installedNow, () => false)
  return {
    canPrompt,
    justInstalled,
    install: async () => {
      const event = deferred
      if (!event) return "unavailable"
      await event.prompt()
      const { outcome } = await event.userChoice
      // The event can be used once.
      deferred = null
      notify()
      return outcome
    },
  }
}
