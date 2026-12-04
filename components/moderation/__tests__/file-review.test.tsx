// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { FileReview } from "../file-review"

/**
 * A moderator never opens a file by accident: the card says what it is and
 * what it may do, "View in browser" asks first, and "Download" names the
 * file as what it is.
 */

const KEY = "proposals/enjin-relay/9cecbd0c-e79d-4d42-8ba7-4305971c2482/media/a3b09884-evil.pdf"

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function show(risks: { id: string; label: string; severe: boolean }[]) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({
        ok: true,
        name: "evil.pdf",
        content_type: "application/pdf",
        size_bytes: 2048,
        risks,
      }),
    ),
  )
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <FileReview fileKey={KEY} />
    </QueryClientProvider>,
  )
}

describe("FileReview", () => {
  it("names what the file may do, and opens nothing until asked twice", async () => {
    show([
      { id: "javascript", label: "Contains JavaScript", severe: true },
      { id: "auto_action", label: "Runs an action when opened", severe: false },
    ])
    expect(await screen.findByText("Contains JavaScript")).toBeTruthy()
    expect(screen.getByText("Runs an action when opened")).toBeTruthy()
    // No link to the file itself before the dialog.
    const links = () => screen.queryAllByRole("link").map((a) => a.getAttribute("href") ?? "")
    expect(links().filter((h) => !h.includes("download=1"))).toEqual([])

    fireEvent.click(screen.getByRole("button", { name: /View in browser/ }))
    expect(await screen.findByText("This file may run code. Open it anyway?")).toBeTruthy()
    const open = screen.getByRole("link", { name: "Open anyway" })
    expect(open.getAttribute("href")).toBe(`/api/moderation/media?key=${encodeURIComponent(KEY)}`)
    expect(open.getAttribute("target")).toBe("_blank")
    expect(open.getAttribute("rel")).toContain("noopener")
  })

  it("downloads under the file's real name, as an attachment", async () => {
    show([])
    expect(await screen.findByText(/A quick scan, not a guarantee/)).toBeTruthy()
    const download = screen.getByRole("link", { name: /Download/ })
    expect(download.getAttribute("href")).toBe(
      `/api/moderation/media?key=${encodeURIComponent(KEY)}&download=1`,
    )
    expect(download.getAttribute("download")).toBe("evil.pdf")
  })
})
