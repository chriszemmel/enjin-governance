/**
 * In-memory stand-in for @/lib/r2/upload. Records every putJson/putObject and
 * lets deleteObjects mutate the same in-memory "bucket" so tests can assert
 * exactly which keys were written or removed.
 */
import { createHash } from "node:crypto"

/**
 * `sha256` is the hash recorded at upload (object metadata): computed from
 * the body when absent, and null for a file stored before hashes were
 * recorded. `bytes` holds the exact bytes of a binary upload (putObject),
 * which a utf8 `body` string can't; `cacheControl` is what the upload set.
 */
export type BucketEntry = {
  body: string
  contentType: string
  sha256?: string | null
  bytes?: Buffer
  cacheControl?: string
}

export const bucket = new Map<string, BucketEntry>()
export const deleteCalls: string[][] = []
/** Every key putObject wrote, in order. */
export const putCalls: string[] = []
/** Make HEAD requests (stat) or uploads (put) fail, as when storage can't be reached. */
export const faults = { stat: false, put: false, move: false }

export function resetBucket(): void {
  bucket.clear()
  deleteCalls.length = 0
  putCalls.length = 0
  moveCalls.length = 0
  faults.stat = false
  faults.put = false
  faults.move = false
}

/** The stored bytes of an entry, binary uploads included. */
export function bytesOf(entry: BucketEntry): Buffer {
  return entry.bytes ?? Buffer.from(entry.body, "utf8")
}

function sha256Hex(s: string): string {
  return createHash("sha256").update(Buffer.from(s, "utf8")).digest("hex")
}

// stable-ish stringify matching lib/r2/json stringifyStable (sorted keys)
function stringifyStable(value: unknown): string {
  return JSON.stringify(value, (_k, v) => {
    if (v && typeof v === "object" && !Array.isArray(v)) {
      return Object.keys(v as Record<string, unknown>)
        .sort()
        .reduce((acc: Record<string, unknown>, k) => {
          acc[k] = (v as Record<string, unknown>)[k]
          return acc
        }, {})
    }
    return v
  })
}

export type PutObjectResult = {
  key: string
  url: string
  sha256: string
  sizeBytes: number
}

export async function putJson(key: string, value: unknown): Promise<PutObjectResult> {
  const json = stringifyStable(value)
  bucket.set(key, { body: json, contentType: "application/json" })
  return {
    key,
    url: `https://fake.local/r/${key}`,
    sha256: sha256Hex(json),
    sizeBytes: Buffer.byteLength(json, "utf8"),
  }
}

export async function putObject(args: {
  key: string
  body: Uint8Array | Buffer
  contentType: string
  cacheControl?: string
}): Promise<PutObjectResult> {
  if (faults.put) throw new Error("storage unreachable")
  const body = Buffer.from(args.body)
  putCalls.push(args.key)
  bucket.set(args.key, {
    body: body.toString("utf8"),
    contentType: args.contentType,
    bytes: body,
    ...(args.cacheControl ? { cacheControl: args.cacheControl } : {}),
  })
  return {
    key: args.key,
    url: `https://fake.local/r/${args.key}`,
    sha256: createHash("sha256").update(body).digest("hex"),
    sizeBytes: body.byteLength,
  }
}

export async function deleteObjects(keys: string[]): Promise<void> {
  const unique = [...new Set(keys.filter(Boolean))]
  deleteCalls.push(unique)
  for (const k of unique) bucket.delete(k)
}

export const moveCalls: [string, string][] = []

export async function moveObject(from: string, to: string): Promise<boolean> {
  if (faults.move) throw new Error("storage unreachable")
  const entry = bucket.get(from)
  if (!entry) return false
  moveCalls.push([from, to])
  bucket.set(to, entry)
  bucket.delete(from)
  return true
}

export async function readObjectText(key: string): Promise<string | null> {
  return bucket.get(key)?.body ?? null
}

export async function listObjectKeys(prefix: string): Promise<string[]> {
  return [...bucket.keys()].filter((k) => k.startsWith(prefix))
}

export async function objectExists(key: string): Promise<boolean> {
  return bucket.has(key)
}

export async function statObject(
  key: string,
): Promise<{ sizeBytes: number; contentType: string | null; sha256: string | null } | null> {
  if (faults.stat) throw new Error("storage unreachable")
  const entry = bucket.get(key)
  if (!entry) return null
  const bytes = bytesOf(entry)
  return {
    sizeBytes: bytes.byteLength,
    contentType: entry.contentType,
    sha256:
      entry.sha256 === undefined ? createHash("sha256").update(bytes).digest("hex") : entry.sha256,
  }
}

export async function readObjectBytes(key: string): Promise<Buffer | null> {
  const entry = bucket.get(key)
  return entry ? bytesOf(entry) : null
}

export { sha256Hex }
