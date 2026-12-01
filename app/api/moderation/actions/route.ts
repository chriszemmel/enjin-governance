/**
 * POST /api/moderation/actions
 *
 * A moderator decision on a reported item, or an admin pausing someone's
 * posting. Every action needs a reason and lands in the public log.
 *
 *   keep / blur / hide / restore   moderators (blur: attachments only)
 *   delete_file                    admins, attachments only - removes the
 *                                  file and its thumbnail from storage
 *   suspend / unsuspend            admins, pauses comments, drafts, uploads
 *
 * proposal.json is never touched, so a proposal's EGOV1 verification
 * stays intact whatever happens to its images.
 */

import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"
import { publicKeyHex, requireRole } from "@/lib/auth/roles"
import { initializeWasm, isValidSs58 } from "@/lib/chain/ss58"
import { closeReports, insertAction, setState, setSuspension } from "@/lib/db/moderation"
import {
  allowedActions,
  reportStatusAfter,
  stateAfter,
  type ContentAction,
} from "@/lib/moderation/policy"
import { objectKeysOf, syncStorage } from "@/lib/moderation/quarantine"
import { resolveTarget } from "@/lib/moderation/targets"
import { deleteObjects } from "@/lib/r2/upload"
import { enforceRateLimit, RATE_LIMITS } from "@/lib/rate-limit"

export const runtime = "nodejs"

const reason = z.string().trim().min(3).max(500)

const bodySchema = z.discriminatedUnion("target_type", [
  z
    .object({
      target_type: z.enum(["proposal", "attachment", "comment"]),
      target_id: z.string().min(1).max(300),
      action: z.enum(["keep", "blur", "hide", "restore", "delete_file"]),
      reason,
    })
    .strict(),
  z
    .object({
      target_type: z.literal("user"),
      target_id: z.string().min(1).max(64),
      action: z.enum(["suspend", "unsuspend"]),
      days: z.number().int().min(1).max(365).optional(),
      reason,
    })
    .strict(),
])

export async function POST(request: NextRequest): Promise<NextResponse> {
  const mod = await requireRole("moderator")
  if (mod instanceof NextResponse) return mod

  const rl = await enforceRateLimit({ ...RATE_LIMITS.moderationAction, identity: mod.me.id })
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Too many actions - please slow down." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } },
    )
  }

  let parsed
  try {
    parsed = bodySchema.parse(await request.json())
  } catch {
    return NextResponse.json(
      { ok: false, error: "Pick an action and give a reason (3-500 characters)." },
      { status: 400 },
    )
  }

  if (parsed.target_type === "user") {
    if (mod.role !== "admin") {
      return NextResponse.json({ ok: false, error: "Admins only." }, { status: 403 })
    }
    // Paused by public key: holds whatever network format the wallet
    // signs in with next.
    await initializeWasm()
    if (!isValidSs58(parsed.target_id)) {
      return NextResponse.json({ ok: false, error: "Unknown account." }, { status: 404 })
    }
    const key = publicKeyHex(parsed.target_id)
    const until =
      parsed.action === "suspend"
        ? new Date(Date.now() + (parsed.days ?? 7) * 24 * 60 * 60 * 1000)
        : null
    await setSuspension(key, until, mod.publicKey)
    await insertAction({
      targetType: "user",
      targetId: key,
      proposalId: null,
      network: null,
      referendumIndex: null,
      action: parsed.action,
      reason: parsed.reason,
      source: "moderator",
      actorPublicKey: mod.publicKey,
      actorLabel: mod.label,
    })
    return NextResponse.json({ ok: true, suspended_until: until })
  }

  const action = parsed.action as ContentAction
  if (!allowedActions(parsed.target_type, mod.role).includes(action)) {
    return NextResponse.json(
      {
        ok: false,
        error:
          action === "delete_file"
            ? "Only admins can delete files."
            : `"${action}" doesn't apply to a ${parsed.target_type}.`,
      },
      { status: 403 },
    )
  }

  const target = await resolveTarget(parsed.target_type, parsed.target_id)
  if (!target) {
    return NextResponse.json({ ok: false, error: "That item doesn't exist." }, { status: 404 })
  }

  // The decision is saved first: if that fails, nothing is deleted, and a
  // deleted file always has its "removed" entry.
  await setState({
    targetType: target.type,
    targetId: target.id,
    proposalId: target.proposal?.id ?? null,
    state: stateAfter(action),
    reason: parsed.reason,
    source: "moderator",
  })

  if (action === "delete_file") {
    try {
      // Wherever it is: at its public key, in quarantine, or both.
      await deleteObjects(await objectKeysOf(target.id))
    } catch {
      return NextResponse.json(
        { ok: false, error: "Storage error - the file was not deleted." },
        { status: 502 },
      )
    }
  } else if (target.type === "attachment") {
    // A file that may not be served leaves its public key (the bucket's
    // public URL would still serve it); one that may comes back. The
    // decision above already stands, so /r answers correctly either way.
    try {
      await syncStorage(target.id, { state: stateAfter(action), source: "moderator" })
    } catch {
      return NextResponse.json(
        {
          ok: false,
          error: "The decision is saved, but the file couldn't be moved. Choose the action again.",
        },
        { status: 502 },
      )
    }
  }
  await closeReports(target.type, target.id, reportStatusAfter(action))
  await insertAction({
    targetType: target.type,
    targetId: target.id,
    proposalId: target.proposal?.id ?? null,
    network: target.network,
    referendumIndex: target.proposal?.referendum_index ?? null,
    referendaPallet: target.proposal?.referenda_pallet ?? null,
    action,
    reason: parsed.reason,
    source: "moderator",
    actorPublicKey: mod.publicKey,
    actorLabel: mod.label,
  })
  return NextResponse.json({ ok: true, state: stateAfter(action) })
}
