/**
 * A file's name always ends in the extension of what it really is.
 *
 * The type of an upload is read from its bytes (lib/r2/sniff.ts) and
 * stored, but its name came from the uploader: a PDF called "report.html"
 * would be saved under that name by a download and then opened as a web
 * page. So the extension follows the stored type wherever a name is made:
 * the bucket key, the name a proposal lists, and the name a download gets.
 */

const EXTENSION: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "application/pdf": "pdf",
}

/** Extensions that already name a type correctly (".jpeg" is a JPEG too). */
const ALSO: Record<string, string[]> = { "image/jpeg": ["jpeg"] }

/**
 * `name` with the extension of `contentType`: kept when it already fits,
 * otherwise the last extension is replaced (or one added). Names of types
 * not listed are returned as they are.
 */
export function nameForType(name: string, contentType: string): string {
  const ext = EXTENSION[contentType]
  if (!ext) return name
  const dot = name.lastIndexOf(".")
  const current = dot > 0 ? name.slice(dot + 1).toLowerCase() : ""
  if (current === ext || ALSO[contentType]?.includes(current)) return name
  const stem = dot > 0 ? name.slice(0, dot) : name
  return `${stem || "file"}.${ext}`
}
