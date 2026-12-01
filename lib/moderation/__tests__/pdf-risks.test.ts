import { describe, expect, it } from "vitest"
import { pdfRisks } from "@/lib/moderation/pdf-risks"

const pdf = (body: string) => Buffer.from(`%PDF-1.7\n${body}\n%%EOF\n`, "latin1")

describe("pdfRisks", () => {
  it("finds nothing in a plain document", () => {
    expect(pdfRisks(pdf("1 0 obj << /Type /Page /Contents 2 0 R >> endobj"))).toEqual([])
  })

  it("names scripts, automatic actions, launches, embedded files and the rest", () => {
    const body = [
      "<< /OpenAction << /S /JavaScript /JS (app.alert(1)) >> >>",
      "<< /S /Launch /F (cmd.exe) >>",
      "<< /EmbeddedFiles << /Names [] >> >>",
      "<< /Encrypt 9 0 R >>",
      "<< /XFA 3 0 R >>",
      "<< /RichMedia 4 0 R >>",
      "<< /S /SubmitForm /F (https://x) >>",
      "<< /Type /ObjStm /N 3 >>",
    ].join("\n")
    expect(pdfRisks(pdf(body))).toEqual([
      "javascript",
      "auto_action",
      "launch",
      "embedded_file",
      "encrypted",
      "xfa_form",
      "rich_media",
      "submits_data",
      "hidden_objects",
    ])
  })

  it("sees through #xx escapes in names", () => {
    expect(pdfRisks(pdf("<< /S /J#61vaScript /J#53 (x) >>"))).toEqual(["javascript"])
    expect(pdfRisks(pdf("<< /#4F#70enAction 5 0 R >>"))).toEqual(["auto_action"])
  })

  it("doesn't mistake longer names for the short ones", () => {
    expect(pdfRisks(pdf("<< /JSON 1 /AAx 2 /Launcher 3 /Encryption 4 >>"))).toEqual([])
  })
})
