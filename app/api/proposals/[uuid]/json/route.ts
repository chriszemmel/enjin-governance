/**
 * GET /api/proposals/[uuid]/json
 *
 * Server-side proxy for the proposal's canonical JSON in R2. Exists
 * because the R2 dev URL doesn't return `Access-Control-Allow-Origin`
 * by default, so browser fetches direct to the bucket fail with a CORS
 * error and the metadata header on `/proposals/[index]` can't verify
 * the sha256.
 *
 * The proxy:
 *   - Looks up the row by UUID to get the canonical `json_url`.
 *   - Reads the object it names straight from the bucket (no CORS, and no
 *     dependency on the bucket's public URL) and sends the raw bytes back
 *     to the client so the browser can sha256-verify them.
 *   - Adds an `X-Proposal-Sha256` header carrying the hash we have on
 *     file, so the client can cross-check without a second round-trip.
 *
 * External indexers don't need this - they can fetch the bucket URL
 * directly. Only browser callers go through here.
 *
 * Proposals that haven't reached the chain are private: only their
 * proposer, signed in, can load them (to resume a draft).
 */

import { type NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { getCurrentUser } from "@/lib/auth/current-user"
import { initializeWasm, samePublicKey } from "@/lib/chain/ss58"
import { isDbConfigured } from "@/lib/db/client"
import { getProposalById } from "@/lib/db/proposals"
import { isProposalJsonKey, keyFromPublicUrl, proposalPrefix } from "@/lib/r2/paths"
import { readObjectBytes } from "@/lib/r2/upload"

export const runtime = "nodejs"

const uuidSchema = z.guid()

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ uuid: string }> },
): Promise<NextResponse> {
  if (!isDbConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Database is not configured" },
      { status: 503 },
    )
  }

  const { uuid: raw } = await context.params
  const parsed = uuidSchema.safeParse(raw)
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: "Invalid proposal uuid" },
      { status: 400 },
    )
  }

  const row = await getProposalById(parsed.data)
  if (!row) {
    return NextResponse.json(
      { ok: false, error: "Not found" },
      { status: 404 },
    )
  }
  if (row.status !== "on_chain") {
    const me = await getCurrentUser().catch(() => null)
    await initializeWasm()
    let own = false
    try {
      own = me != null && samePublicKey(me.address, row.proposer_address)
    } catch {
      own = false
    }
    if (!own) {
      return NextResponse.json({ ok: false, error: "Not found" }, { status: 404 })
    }
  }

  // Read straight from the bucket, by the key the stored URL names (or
  // the row's key), never by fetching the URL: older proposals point at
  // the bucket's public r2.dev URL, and the app must not depend on it.
  const fromUrl = keyFromPublicUrl(row.json_url)
  const key = fromUrl.startsWith(proposalPrefix(row.network, row.id)) && isProposalJsonKey(fromUrl)
    ? fromUrl
    : row.json_key
  let bytes: Buffer | null
  try {
    bytes = await readObjectBytes(key)
  } catch (e) {
    console.error("[proposals/json] storage read failed", e instanceof Error ? e.message : String(e))
    return NextResponse.json(
      { ok: false, error: "The proposal file could not be read. Try again." },
      { status: 502 },
    )
  }
  if (!bytes) {
    return NextResponse.json(
      { ok: false, error: "The proposal file could not be read. Try again." },
      { status: 502 },
    )
  }

  const body = new Uint8Array(bytes)
  return new NextResponse(body, {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "private, no-cache, must-revalidate",
      "x-proposal-sha256": row.json_sha256,
      // Lets the create page decide whether "Resume" can re-stage this row
      // in place (only unsigned drafts can).
      "x-proposal-status": row.status,
      "x-proposal-bucket-url": row.json_url,
    },
  })
}
