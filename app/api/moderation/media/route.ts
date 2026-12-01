/**
 * GET /api/moderation/media?key=<bucket key>[&inspect=1 | &download=1]
 *
 * Moderators need to see a withheld file to decide on it, while /r refuses
 * to serve it to everyone else. Never cached.
 *
 *   (plain)      the file, shown in the browser (`inline`)
 *   download=1   the same bytes as a download (`attachment`), named with
 *                the extension of what the file is
 *   inspect=1    what the file is, without its bytes: type, size, name and,
 *                for a PDF, what it may do when opened (lib/moderation/
 *                pdf-risks.ts), so a moderator can decide whether to open it
 */

import { NextResponse, type NextRequest } from "next/server"
import { GetObjectCommand } from "@aws-sdk/client-s3"
import { requireRole } from "@/lib/auth/roles"
import { PDF_RISK_LABELS, SEVERE_PDF_RISKS, pdfRisks } from "@/lib/moderation/pdf-risks"
import { parseMediaKey } from "@/lib/moderation/policy"
import { storedKeysOf } from "@/lib/moderation/quarantine"
import { getR2Client, isR2Configured, r2Bucket } from "@/lib/r2/client"
import { ownMediaKey } from "@/lib/r2/paths"
import { nameForType } from "@/lib/uploads/file-names"

export const runtime = "nodejs"

const NO_STORE = { "Cache-Control": "private, no-store" }

/** The stored file's bytes and type, wherever it is, or null. Throws when the database fails. */
async function readStored(key: string): Promise<{ bytes: Uint8Array; type: string } | null> {
  // A withheld file sits in quarantine (lib/moderation/quarantine.ts).
  for (const stored of await storedKeysOf(key)) {
    try {
      const res = await getR2Client().send(
        new GetObjectCommand({ Bucket: r2Bucket(), Key: stored }),
      )
      if (!res.Body) continue
      return {
        bytes: await res.Body.transformToByteArray(),
        type: res.ContentType ?? "application/octet-stream",
      }
    } catch {
      // Not there: try the next place.
    }
  }
  return null
}

/** The name a moderator sees and a download gets: the stored name, without its random prefix. */
function fileName(key: string, type: string): string {
  const stored = key.slice(key.lastIndexOf("/") + 1).replace(/^[0-9a-f]{8}-/, "")
  return nameForType(stored || "file", type)
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const mod = await requireRole("moderator")
  if (mod instanceof NextResponse) return mod
  if (!isR2Configured()) {
    return NextResponse.json({ ok: false, error: "Storage is not configured" }, { status: 503 })
  }
  const params = new URL(request.url).searchParams
  const key = params.get("key") ?? ""
  const parsed = parseMediaKey(key)
  if (!parsed || !ownMediaKey(key, parsed.network, parsed.proposalId)) {
    return NextResponse.json({ ok: false, error: "Not a proposal file" }, { status: 400 })
  }
  let file: Awaited<ReturnType<typeof readStored>>
  try {
    file = await readStored(key)
  } catch {
    return NextResponse.json(
      { ok: false, error: "Temporarily unavailable" },
      { status: 503, headers: NO_STORE },
    )
  }
  if (!file) {
    return NextResponse.json({ ok: false, error: "Not found" }, { status: 404, headers: NO_STORE })
  }
  const name = fileName(key, file.type)

  if (params.get("inspect") === "1") {
    const risks = file.type === "application/pdf" ? pdfRisks(file.bytes) : []
    return NextResponse.json(
      {
        ok: true,
        name,
        content_type: file.type,
        size_bytes: file.bytes.byteLength,
        risks: risks.map((id) => ({
          id,
          label: PDF_RISK_LABELS[id],
          severe: SEVERE_PDF_RISKS.has(id),
        })),
      },
      { headers: NO_STORE },
    )
  }

  const download = params.get("download") === "1"
  return new NextResponse(file.bytes, {
    headers: {
      ...NO_STORE,
      "Content-Type": file.type,
      // Names are a-z, 0-9, ".", "_" and "-" only (sanitiseFilename).
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${name}"`,
      "X-Content-Type-Options": "nosniff",
      // An image can't run anything, and nothing else may either; a PDF is
      // left to the browser's own viewer, which a sandbox would block.
      ...(file.type.startsWith("image/")
        ? { "Content-Security-Policy": "default-src 'none'; img-src 'self'; sandbox" }
        : {}),
    },
  })
}
