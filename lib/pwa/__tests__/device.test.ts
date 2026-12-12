import { describe, expect, it } from "vitest"
import { inAppBrowserOf, isIosSafari, isStandalone, platformOf, pushSupportOf } from "@/lib/pwa/device"

const UA = {
  iphoneSafari:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
  iphoneChrome:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0 Mobile/15E148 Safari/604.1",
  android:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36",
  mac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15",
  instagram:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 330.0",
}

describe("platformOf", () => {
  it("tells iPhone, Android and a computer apart", () => {
    expect(platformOf({ userAgent: UA.iphoneSafari })).toBe("ios")
    expect(platformOf({ userAgent: UA.android })).toBe("android")
    expect(platformOf({ userAgent: UA.mac })).toBe("desktop")
  })
  it("knows an iPad that says it is a Mac by its touch screen", () => {
    expect(platformOf({ userAgent: UA.mac, maxTouchPoints: 5 })).toBe("ios")
  })
})

describe("inAppBrowserOf", () => {
  it("names the app whose built-in browser shows the page", () => {
    expect(inAppBrowserOf({ userAgent: UA.instagram })).toBe("Instagram")
    expect(inAppBrowserOf({ userAgent: UA.iphoneSafari }, { TelegramWebviewProxy: {} })).toBe("Telegram")
    expect(inAppBrowserOf({ userAgent: UA.iphoneSafari })).toBeNull()
    expect(inAppBrowserOf({ userAgent: UA.android })).toBeNull()
  })
})

describe("isIosSafari", () => {
  it("is Safari itself, not Chrome on iPhone and not a Mac", () => {
    expect(isIosSafari({ userAgent: UA.iphoneSafari })).toBe(true)
    expect(isIosSafari({ userAgent: UA.iphoneChrome })).toBe(false)
    expect(isIosSafari({ userAgent: UA.mac })).toBe(false)
  })
})

describe("isStandalone", () => {
  it("reads iOS's flag or the display mode", () => {
    expect(isStandalone({ userAgent: "", standalone: true })).toBe(true)
    expect(isStandalone({ userAgent: "" }, () => ({ matches: true }))).toBe(true)
    expect(isStandalone({ userAgent: "" }, () => ({ matches: false }))).toBe(false)
  })
})

describe("pushSupportOf", () => {
  const full = { hasServiceWorker: true, hasPushManager: true, hasNotification: true }
  it("on iPhone push needs the Home Screen app", () => {
    expect(pushSupportOf({ ...full, platform: "ios", standalone: false, inApp: null })).toBe("needs-install")
    expect(pushSupportOf({ ...full, platform: "ios", standalone: true, inApp: null })).toBe("ready")
  })
  it("an in-app browser never gets push, whatever it claims", () => {
    expect(pushSupportOf({ ...full, platform: "android", standalone: false, inApp: "Telegram" })).toBe(
      "unsupported",
    )
  })
  it("elsewhere it needs the three browser features", () => {
    expect(pushSupportOf({ ...full, platform: "desktop", standalone: false, inApp: null })).toBe("ready")
    expect(
      pushSupportOf({ ...full, hasPushManager: false, platform: "desktop", standalone: false, inApp: null }),
    ).toBe("unsupported")
  })
})
