import { describe, expect, it } from "vitest"
import { isAllowedPushEndpoint, pushSubscriptionSchema } from "@/lib/alerts/push-endpoint"

describe("isAllowedPushEndpoint", () => {
  it("accepts the push services of Google, Apple, Mozilla and Microsoft", () => {
    for (const url of [
      "https://fcm.googleapis.com/fcm/send/abc",
      "https://web.push.apple.com/abc",
      "https://updates.push.services.mozilla.com/wpush/v2/abc",
      "https://db5p.notify.windows.com/w/?token=abc",
    ]) {
      expect(isAllowedPushEndpoint(url), url).toBe(true)
    }
  })

  it("refuses everything else: other hosts, look-alikes, http, ports, credentials", () => {
    for (const url of [
      "https://example.com/push",
      "http://fcm.googleapis.com/fcm/send/abc",
      "https://fcm.googleapis.com.evil.example/x",
      "https://evil.example/fcm.googleapis.com",
      "https://fcm.googleapis.com:8443/x",
      "https://user:pw@fcm.googleapis.com/x",
      "https://169.254.169.254/latest/meta-data",
      "https://localhost/x",
      "https://push.apple.com/x",
      "not a url",
      "",
    ]) {
      expect(isAllowedPushEndpoint(url), url).toBe(false)
    }
  })
})

describe("pushSubscriptionSchema", () => {
  const keys = { p256dh: "B".repeat(87), auth: "a".repeat(22) }
  it("takes what PushSubscription.toJSON() gives", () => {
    expect(
      pushSubscriptionSchema.safeParse({ endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys })
        .success,
    ).toBe(true)
  })
  it("refuses a foreign endpoint or malformed keys", () => {
    expect(pushSubscriptionSchema.safeParse({ endpoint: "https://example.com/x", keys }).success).toBe(false)
    expect(
      pushSubscriptionSchema.safeParse({
        endpoint: "https://fcm.googleapis.com/x",
        keys: { ...keys, auth: "has spaces" },
      }).success,
    ).toBe(false)
  })
})
