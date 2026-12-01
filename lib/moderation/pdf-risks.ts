/**
 * What a PDF may do when someone opens it, read from its bytes without
 * parsing or running anything, so a moderator knows before opening a
 * file whether it carries code, automatic actions or hidden files.
 *
 * A byte scan is a hint, not a verdict: it reads names as they appear in
 * the file (after undoing `#xx` escapes, which hide "/JavaScript" as
 * "/J#61vaScript"), so it can't see inside compressed object streams.
 * Those are reported as well, since they can hide everything else.
 */

export type PdfRisk =
  | "javascript"
  | "auto_action"
  | "launch"
  | "embedded_file"
  | "encrypted"
  | "xfa_form"
  | "rich_media"
  | "submits_data"
  | "hidden_objects"

const SIGNS: { risk: PdfRisk; pattern: RegExp }[] = [
  { risk: "javascript", pattern: /\/(JavaScript|JS)(?![A-Za-z])/ },
  { risk: "auto_action", pattern: /\/(OpenAction|AA)(?![A-Za-z])/ },
  { risk: "launch", pattern: /\/Launch(?![A-Za-z])/ },
  { risk: "embedded_file", pattern: /\/(EmbeddedFiles?|FileAttachment)(?![A-Za-z])/ },
  { risk: "encrypted", pattern: /\/Encrypt(?![A-Za-z])/ },
  { risk: "xfa_form", pattern: /\/XFA(?![A-Za-z])/ },
  { risk: "rich_media", pattern: /\/RichMedia(?![A-Za-z])/ },
  { risk: "submits_data", pattern: /\/(SubmitForm|ImportData|GoToR)(?![A-Za-z])/ },
  { risk: "hidden_objects", pattern: /\/ObjStm(?![A-Za-z])/ },
]

/** What each risk means, for the moderator. */
export const PDF_RISK_LABELS: Record<PdfRisk, string> = {
  javascript: "Contains JavaScript",
  auto_action: "Runs an action when opened",
  launch: "Can start a program or open a file",
  embedded_file: "Carries embedded files",
  encrypted: "Is encrypted, so its content can't be checked",
  xfa_form: "Contains an XFA form",
  rich_media: "Contains Flash or other rich media",
  submits_data: "Can send data or open other documents",
  hidden_objects: "Keeps objects in compressed streams this scan can't read",
}

/** Risks serious enough that the file should not be opened at all. */
export const SEVERE_PDF_RISKS: ReadonlySet<PdfRisk> = new Set([
  "javascript",
  "launch",
  "embedded_file",
  "rich_media",
])

/** The risks the bytes of a PDF show, in the order of PDF_RISK_LABELS. */
export function pdfRisks(bytes: Uint8Array): PdfRisk[] {
  // latin1 keeps one character per byte; then undo #xx escapes in names.
  const text = Buffer.from(bytes)
    .toString("latin1")
    .replace(/#([0-9A-Fa-f]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
  return SIGNS.filter((s) => s.pattern.test(text)).map((s) => s.risk)
}
