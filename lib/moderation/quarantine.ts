/**
 * Where a withheld attachment is stored.
 *
 * /r refuses to serve a file that is held, hidden or removed, but the
 * bucket's public r2.dev URL serves any object whose key is known, and the
 * keys of withheld files are no secret (the proposal page needs them). So
 * a withheld file doesn't stay at its public key: it is moved, with its
 * thumbnail, to `quarantine/<128 random bits>/<name>`, a key nobody can
 * guess and r2.dev can't list. moderation_state.quarantine_key remembers
 * where (016_moderation_quarantine.sql); once the file may be served
 * again it moves back.
 *
 * The rule, kept by syncStorage: a file is in quarantine exactly when
 * mediaServable() says it may not be served.
 */

import "server-only"
import { randomBytes } from "node:crypto"
import { isDbConfigured } from "@/lib/db/client"
import { isMissingTable } from "@/lib/db/errors"
import { getState, listQuarantined, setQuarantineKey } from "@/lib/db/moderation"
import { thumbKeyFor } from "@/lib/governance/proposal-media"
import { moveObject, objectExists } from "@/lib/r2/upload"
import { mediaServable, type ModerationStateValue } from "./policy"

export const QUARANTINE_PREFIX = "quarantine/"

/** A fresh, unguessable key for a withheld file; the name stays readable. */
export function newQuarantineKey(key: string): string {
  const name = key.slice(key.lastIndexOf("/") + 1) || "file"
  return `${QUARANTINE_PREFIX}${randomBytes(16).toString("hex")}/${name}`
}

/** Where this attachment's file sits in quarantine, or null. Throws when the database fails. */
export async function quarantineKeyOf(key: string): Promise<string | null> {
  // Without a database nothing is moderated, so nothing is in quarantine.
  if (!isDbConfigured()) return null
  try {
    return (await getState("attachment", key))?.quarantine_key ?? null
  } catch (err) {
    // Before migration 011 nothing is moderated either.
    if (isMissingTable(err)) return null
    throw err
  }
}

/**
 * Every key the file may be stored under, the likeliest first: its
 * quarantine key, then its public key (a move cut short leaves it there).
 */
export async function storedKeysOf(key: string): Promise<string[]> {
  const q = await quarantineKeyOf(key)
  return q ? [q, key] : [key]
}

/** Whether the file exists anywhere. Throws when storage or the database fails. */
export async function attachmentStored(key: string): Promise<boolean> {
  for (const k of await storedKeysOf(key)) {
    if (await objectExists(k)) return true
  }
  return false
}

/**
 * Every object to delete with this attachment: the file and its thumbnail,
 * at the public key and in quarantine. If the database can't say where
 * the quarantined copy is, only the public keys are given: that copy can't
 * be reached by anyone, and a delete must not wait on it.
 */
export async function objectKeysOf(key: string): Promise<string[]> {
  const q = await quarantineKeyOf(key).catch(() => null)
  return [key, thumbKeyFor(key), ...(q ? [q, thumbKeyFor(q)] : [])]
}

/** The quarantined copies of every attachment under a proposal's folder. */
export async function quarantinedObjectsUnder(prefix: string): Promise<string[]> {
  const rows = await listQuarantined(prefix)
  return rows.flatMap((r) => [r.quarantine_key, thumbKeyFor(r.quarantine_key)])
}

/**
 * Move the file (and thumbnail) out of its public key. The quarantine key
 * is recorded first, so the file is never somewhere the database doesn't
 * know. The state row must exist. Safe to repeat after a failure.
 */
export async function quarantine(key: string): Promise<string> {
  let q = await quarantineKeyOf(key)
  if (!q) {
    q = newQuarantineKey(key)
    await setQuarantineKey(key, q)
  }
  await moveObject(key, q)
  await moveObject(thumbKeyFor(key), thumbKeyFor(q))
  return q
}

/** Move a quarantined file back to its public key. Safe to repeat after a failure. */
export async function release(key: string): Promise<void> {
  const q = await quarantineKeyOf(key)
  if (!q) return
  await moveObject(q, key)
  await moveObject(thumbKeyFor(q), thumbKeyFor(key))
  await setQuarantineKey(key, null)
}

/**
 * Put the file where its new state says it belongs: in quarantine when it
 * may not be served, at its public key when it may. Call after the state
 * is saved; throws when storage or the database fails (the state stands,
 * so /r already answers correctly, and repeating the action finishes the
 * move).
 */
export async function syncStorage(
  key: string,
  next: { state: ModerationStateValue; source?: string | null },
): Promise<void> {
  if (mediaServable(next)) await release(key)
  else await quarantine(key)
}
