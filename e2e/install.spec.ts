import { devices, type Page } from "@playwright/test"
import { expect, test } from "./support/test"

const noOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)

test("/install shows a computer the steps for a computer", async ({ page }) => {
  const response = await page.goto("/install")
  expect(response?.status()).toBe(200)
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Install the app")
  const tabs = page.getByRole("tablist", { name: "Your device" })
  await expect(tabs.getByRole("tab", { name: /Computer/ })).toHaveAttribute("aria-selected", "true")
  await expect(page.getByRole("tabpanel")).toContainText("Chrome and Edge")

  await tabs.getByRole("tab", { name: /Android/ }).click()
  await expect(tabs.getByRole("tab", { name: /Android/ })).toHaveAttribute("aria-selected", "true")
  await expect(page.getByRole("tabpanel")).not.toContainText("Chrome and Edge")
})

test.describe("on an iPhone", () => {
  // The phone's user agent and screen, in the Chromium the suite runs.
  const { defaultBrowserType: _, ...iphone } = devices["iPhone 13"]
  test.use(iphone)

  test("/install opens on the iPhone steps and fits the screen", async ({ page }) => {
    await page.goto("/install")
    await expect(
      page.getByRole("tablist", { name: "Your device" }).getByRole("tab", { name: /iPhone/ }),
    ).toHaveAttribute("aria-selected", "true")
    await expect(page.getByRole("tabpanel")).toContainText("Add to Home Screen")
    expect(await noOverflow(page)).toBeLessThanOrEqual(0)
  })

  test("the menu links to it", async ({ page }) => {
    await page.goto("/proposals")
    await page.getByRole("button", { name: "Open menu" }).last().click()
    await page.getByRole("link", { name: "Install the app" }).click()
    await expect(page).toHaveURL(/\/install$/)
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Install the app")
  })
})

test("the manifest offers icons a phone can use, and they exist", async ({ request }) => {
  const manifest = await (await request.get("/manifest.webmanifest")).json()
  expect(manifest.display).toBe("standalone")
  const pngs = manifest.icons.filter((i: { type: string }) => i.type === "image/png")
  expect(pngs.map((i: { sizes: string }) => i.sizes)).toEqual(
    expect.arrayContaining(["192x192", "512x512"]),
  )
  expect(pngs.some((i: { purpose: string }) => i.purpose === "maskable")).toBe(true)
  for (const icon of pngs) {
    const res = await request.get(icon.src)
    expect(res.status(), icon.src).toBe(200)
    expect(res.headers()["content-type"]).toBe("image/png")
  }
})
