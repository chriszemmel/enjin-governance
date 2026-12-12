/**
 * What this browser is and what it can do, for the install guide and the
 * push switch. Read from the user agent and a few globals; every function
 * takes them as arguments so the rules are tested without a browser.
 */

export type Platform = "ios" | "android" | "desktop"

type Nav = { userAgent: string; maxTouchPoints?: number; standalone?: boolean }

export function platformOf(nav: Nav): Platform {
  const ua = nav.userAgent
  // An iPad says it is a Mac; a Mac has no touch screen.
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && (nav.maxTouchPoints ?? 0) > 1)) {
    return "ios"
  }
  return /Android/.test(ua) ? "android" : "desktop"
}

/**
 * The app whose built-in browser shows this page, or null in a real
 * browser. Such a browser cannot install the site, has no wallet extension
 * and may forget its cookies, so the page says so instead of failing.
 */
export function inAppBrowserOf(nav: Nav, globals: Record<string, unknown> = {}): string | null {
  const ua = nav.userAgent
  if ("TelegramWebviewProxy" in globals || "TelegramWebview" in globals || /Telegram/i.test(ua)) {
    return "Telegram"
  }
  if (/Instagram/.test(ua)) return "Instagram"
  if (/FBAN|FBAV|FB_IAB/.test(ua)) return "Facebook"
  if (/\bLine\//.test(ua)) return "LINE"
  if (/LinkedInApp/.test(ua)) return "LinkedIn"
  if (/TikTok|musical_ly|BytedanceWebview/.test(ua)) return "TikTok"
  if (/Twitter/.test(ua)) return "X"
  if (/Discord/.test(ua)) return "Discord"
  return null
}

/** Safari itself on iPhone or iPad: the only iOS browser with Add to Home Screen everywhere. */
export function isIosSafari(nav: Nav): boolean {
  return (
    platformOf(nav) === "ios" && /Safari\//.test(nav.userAgent) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(nav.userAgent)
  )
}

/** Opened from the Home Screen, the Dock or an installed window. */
export function isStandalone(nav: Nav, matchMedia?: (query: string) => { matches: boolean }): boolean {
  return nav.standalone === true || matchMedia?.("(display-mode: standalone)").matches === true
}

export type PushSupport =
  /** Push can be switched on here. */
  | "ready"
  /** iPhone or iPad in a browser tab: push only works in the Home Screen app. */
  | "needs-install"
  /** An in-app browser, or a browser without push. */
  | "unsupported"

export function pushSupportOf(a: {
  platform: Platform
  standalone: boolean
  inApp: string | null
  hasServiceWorker: boolean
  hasPushManager: boolean
  hasNotification: boolean
}): PushSupport {
  if (a.inApp) return "unsupported"
  if (a.platform === "ios" && !a.standalone) return "needs-install"
  return a.hasServiceWorker && a.hasPushManager && a.hasNotification ? "ready" : "unsupported"
}

export type DeviceInfo = {
  platform: Platform
  standalone: boolean
  inApp: string | null
  iosSafari: boolean
  push: PushSupport
}

/** Everything above for the browser this runs in. Call after mount, never on the server. */
export function readDevice(): DeviceInfo {
  const nav = navigator as Navigator & { standalone?: boolean }
  const platform = platformOf(nav)
  const standalone = isStandalone(nav, (q) => window.matchMedia(q))
  const inApp = inAppBrowserOf(nav, window as unknown as Record<string, unknown>)
  return {
    platform,
    standalone,
    inApp,
    iosSafari: isIosSafari(nav),
    push: pushSupportOf({
      platform,
      standalone,
      inApp,
      hasServiceWorker: "serviceWorker" in navigator,
      hasPushManager: "PushManager" in window,
      hasNotification: "Notification" in window,
    }),
  }
}
