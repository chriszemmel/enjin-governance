import { describe, expect, it } from "vitest"
import { nameForType } from "@/lib/uploads/file-names"

describe("nameForType", () => {
  it("replaces an extension that names another type", () => {
    expect(nameForType("evil.html", "application/pdf")).toBe("evil.pdf")
    expect(nameForType("chart.pdf.html", "image/png")).toBe("chart.pdf.png")
    expect(nameForType("photo.svg", "image/jpeg")).toBe("photo.jpg")
  })

  it("adds one where there is none", () => {
    expect(nameForType("budget", "application/pdf")).toBe("budget.pdf")
    expect(nameForType(".htaccess", "image/gif")).toBe(".htaccess.gif")
  })

  it("keeps a fitting extension, in any case, and .jpeg for a JPEG", () => {
    expect(nameForType("Roadmap.PNG", "image/png")).toBe("Roadmap.PNG")
    expect(nameForType("team.jpeg", "image/jpeg")).toBe("team.jpeg")
    expect(nameForType("anim.webp", "image/webp")).toBe("anim.webp")
  })

  it("leaves names of other types alone", () => {
    expect(nameForType("notes.txt", "text/plain")).toBe("notes.txt")
  })
})
