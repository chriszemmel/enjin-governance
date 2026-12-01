/**
 * Moderation tables (scripts/011_moderation.sql): roles, per-item state,
 * the public action log and reports.
 */

import "server-only"
import { getSql } from "./client"
import type {
  ModerationRole,
  ModerationStateValue,
  ModerationTarget,
  ReportCategory,
} from "@/lib/moderation/policy"

type Source = "moderator" | "proposer" | "automatic"

type ModerationStateRow = {
  target_type: ModerationTarget
  target_id: string
  proposal_id: string | null
  state: ModerationStateValue
  reason: string | null
  source: Source
  updated_at: Date
  /**
   * Where a withheld attachment is stored instead of its public key
   * (016_moderation_quarantine.sql); null or absent when it is at its key.
   * Server-only: never send it to a browser.
   */
  quarantine_key?: string | null
}

export type ModerationActionRow = {
  id: string
  target_type: ModerationTarget | "user" | "role"
  target_id: string
  proposal_id: string | null
  network: string | null
  referendum_index: number | null
  /** Which pallet the index counts in (migration 014). */
  referenda_pallet: string
  action: string
  reason: string
  source: Source
  actor_public_key: string | null
  actor_label: string | null
  created_at: Date
}

// ---- roles -------------------------------------------------------------------

export async function getGrantedRole(publicKey: string): Promise<ModerationRole | null> {
  const rows = (await getSql()`
    SELECT role FROM moderation_roles WHERE public_key = ${publicKey} LIMIT 1
  `) as { role: ModerationRole }[]
  return rows[0]?.role ?? null
}

export async function listRoles(): Promise<
  { public_key: string; role: ModerationRole; granted_by: string | null; created_at: Date }[]
> {
  return (await getSql()`
    SELECT public_key, role, granted_by, created_at FROM moderation_roles ORDER BY created_at ASC
  `) as { public_key: string; role: ModerationRole; granted_by: string | null; created_at: Date }[]
}

export async function grantRole(
  publicKey: string,
  role: ModerationRole,
  by: string,
): Promise<void> {
  await getSql()`
    INSERT INTO moderation_roles (public_key, role, granted_by)
    VALUES (${publicKey}, ${role}, ${by})
    ON CONFLICT (public_key) DO UPDATE SET role = EXCLUDED.role, granted_by = EXCLUDED.granted_by
  `
}

export async function revokeRole(publicKey: string): Promise<boolean> {
  const rows = (await getSql()`
    DELETE FROM moderation_roles WHERE public_key = ${publicKey} RETURNING public_key
  `) as unknown[]
  return rows.length > 0
}

// ---- state -------------------------------------------------------------------

export async function getState(
  targetType: ModerationTarget,
  targetId: string,
): Promise<ModerationStateRow | null> {
  const rows = (await getSql()`
    SELECT * FROM moderation_state
     WHERE target_type = ${targetType} AND target_id = ${targetId}
     LIMIT 1
  `) as ModerationStateRow[]
  return rows[0] ?? null
}

/** Non-visible states of these proposals' own text (not their media or comments). */
export async function listProposalTextStates(proposalIds: string[]): Promise<ModerationStateRow[]> {
  if (proposalIds.length === 0) return []
  return (await getSql()`
    SELECT * FROM moderation_state
     WHERE target_type = 'proposal'
       AND state <> 'visible'
       AND target_id = ANY(${proposalIds})
  `) as ModerationStateRow[]
}

/**
 * Non-visible states of a proposal, its attachments and its comments.
 * Uploads checked before their draft existed carry no proposal_id, so
 * attachments are also matched by their folder.
 */
export async function listStatesForProposal(proposalId: string): Promise<ModerationStateRow[]> {
  const folder = `proposals/%/${proposalId}/media/%`
  return (await getSql()`
    SELECT * FROM moderation_state
     WHERE state <> 'visible'
       AND (proposal_id = ${proposalId}
            OR (target_type = 'attachment' AND target_id LIKE ${folder}))
  `) as ModerationStateRow[]
}

export async function setState(a: {
  targetType: ModerationTarget
  targetId: string
  proposalId: string | null
  state: ModerationStateValue
  reason: string
  source: Source
}): Promise<void> {
  await getSql()`
    INSERT INTO moderation_state (target_type, target_id, proposal_id, state, reason, source, updated_at)
    VALUES (${a.targetType}, ${a.targetId}, ${a.proposalId}, ${a.state}, ${a.reason}, ${a.source}, NOW())
    ON CONFLICT (target_type, target_id) DO UPDATE
      SET state = EXCLUDED.state,
          reason = EXCLUDED.reason,
          source = EXCLUDED.source,
          proposal_id = COALESCE(EXCLUDED.proposal_id, moderation_state.proposal_id),
          updated_at = NOW()
  `
}

/**
 * Record where a withheld attachment is stored (null: back at its public
 * key). The state row must exist; throws when the column is missing
 * (migration 016 not applied).
 */
export async function setQuarantineKey(
  targetId: string,
  quarantineKey: string | null,
): Promise<void> {
  const rows = (await getSql()`
    UPDATE moderation_state SET quarantine_key = ${quarantineKey}
     WHERE target_type = 'attachment' AND target_id = ${targetId}
    RETURNING target_id
  `) as unknown[]
  if (rows.length === 0) throw new Error("no moderation state for this attachment")
}

/** Attachments under a folder whose file sits in quarantine: key and where. */
export async function listQuarantined(
  prefix: string,
): Promise<{ target_id: string; quarantine_key: string }[]> {
  const like = `${prefix.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
  return (await getSql()`
    SELECT target_id, quarantine_key FROM moderation_state
     WHERE target_type = 'attachment'
       AND quarantine_key IS NOT NULL
       AND target_id LIKE ${like}
  `) as { target_id: string; quarantine_key: string }[]
}

// ---- public log ----------------------------------------------------------------

export async function insertAction(a: {
  targetType: ModerationActionRow["target_type"]
  targetId: string
  proposalId: string | null
  network: string | null
  referendumIndex: number | null
  /** Defaults to the public referenda. */
  referendaPallet?: string | null
  action: string
  reason: string
  source: Source
  actorPublicKey: string | null
  actorLabel: string | null
}): Promise<void> {
  await getSql()`
    INSERT INTO moderation_actions (
      target_type, target_id, proposal_id, network, referendum_index, referenda_pallet,
      action, reason, source, actor_public_key, actor_label
    ) VALUES (
      ${a.targetType}, ${a.targetId}, ${a.proposalId}, ${a.network}, ${a.referendumIndex},
      ${a.referendaPallet ?? "referenda"},
      ${a.action}, ${a.reason}, ${a.source}, ${a.actorPublicKey}, ${a.actorLabel}
    )
  `
}

export async function listActions(limit: number, before?: Date): Promise<ModerationActionRow[]> {
  const sql = getSql()
  return (
    before
      ? await sql`
          SELECT * FROM moderation_actions WHERE created_at < ${before}
           ORDER BY created_at DESC LIMIT ${limit}`
      : await sql`
          SELECT * FROM moderation_actions ORDER BY created_at DESC LIMIT ${limit}`
  ) as ModerationActionRow[]
}

// ---- reports -------------------------------------------------------------------

/** Returns false when this person already has an open report on the item. */
export async function insertReport(a: {
  targetType: ModerationTarget
  targetId: string
  proposalId: string | null
  source: "user" | "automatic"
  reporterUserId: string | null
  category: ReportCategory
  severity: "low" | "medium" | "high"
  note: string | null
  details: unknown
}): Promise<boolean> {
  const rows = (await getSql()`
    INSERT INTO moderation_reports (
      target_type, target_id, proposal_id, source, reporter_user_id,
      category, severity, note, details
    ) VALUES (
      ${a.targetType}, ${a.targetId}, ${a.proposalId}, ${a.source}, ${a.reporterUserId},
      ${a.category}, ${a.severity}, ${a.note}, ${a.details == null ? null : JSON.stringify(a.details)}
    )
    ON CONFLICT DO NOTHING
    RETURNING id
  `) as unknown[]
  return rows.length > 0
}

/** Open reports on one item (1 means the one just filed is the first). */
export async function openReportCount(
  targetType: ModerationTarget,
  targetId: string,
): Promise<number> {
  const rows = (await getSql()`
    SELECT COUNT(*)::int AS n FROM moderation_reports
     WHERE target_type = ${targetType} AND target_id = ${targetId} AND status = 'open'
  `) as { n: number }[]
  return rows[0]?.n ?? 0
}

export async function closeReports(
  targetType: ModerationTarget,
  targetId: string,
  status: "resolved" | "dismissed",
): Promise<void> {
  await getSql()`
    UPDATE moderation_reports
       SET status = ${status}, resolved_at = NOW()
     WHERE target_type = ${targetType} AND target_id = ${targetId} AND status = 'open'
  `
}

type QueueRow = {
  target_type: ModerationTarget
  target_id: string
  proposal_id: string | null
  reports: number
  user_reports: number
  automatic: boolean
  severity: "low" | "medium" | "high"
  categories: string[]
  notes: string[]
  details: unknown[]
  first_at: Date
  last_at: Date
  state: ModerationStateValue | null
  state_reason: string | null
  network: string | null
  referendum_index: number | null
  referenda_pallet: string | null
  proposal_title: string | null
  proposer_address: string | null
  attachment_name: string | null
  attachment_type: string | null
  comment_body: string | null
  comment_author: string | null
}

/** Open reports grouped per item, most severe and oldest first. */
export async function listQueue(): Promise<QueueRow[]> {
  return (await getSql()`
    WITH open AS (
      SELECT target_type, target_id,
             MAX(proposal_id::text)::uuid AS proposal_id,
             COUNT(*)::int AS reports,
             COUNT(*) FILTER (WHERE source = 'user')::int AS user_reports,
             BOOL_OR(source = 'automatic') AS automatic,
             MAX(CASE severity WHEN 'high' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END) AS sev,
             ARRAY_AGG(DISTINCT category) AS categories,
             ARRAY_REMOVE(ARRAY_AGG(note ORDER BY created_at), NULL) AS notes,
             COALESCE(JSONB_AGG(details) FILTER (WHERE details IS NOT NULL), '[]'::jsonb) AS details,
             MIN(created_at) AS first_at,
             MAX(created_at) AS last_at
        FROM moderation_reports
       WHERE status = 'open'
       GROUP BY target_type, target_id
    )
    , located AS (
      -- Uploads checked before their draft existed have no proposal_id;
      -- their key names the proposal folder.
      SELECT open.*,
             COALESCE(
               open.proposal_id,
               CASE WHEN open.target_type = 'attachment'
                    THEN split_part(open.target_id, '/', 3)::uuid END
             ) AS pid
        FROM open
    )
    SELECT o.target_type, o.target_id, o.pid AS proposal_id, o.reports, o.user_reports, o.automatic,
           CASE o.sev WHEN 3 THEN 'high' WHEN 2 THEN 'medium' ELSE 'low' END AS severity,
           o.categories, o.notes, o.details, o.first_at, o.last_at,
           s.state, s.reason AS state_reason,
           p.network, p.referendum_index, p.referenda_pallet, p.title AS proposal_title,
           p.proposer_address,
           a.filename AS attachment_name, a.content_type AS attachment_type,
           LEFT(c.body_markdown, 400) AS comment_body, c.author_address AS comment_author
      FROM located o
      LEFT JOIN moderation_state s ON s.target_type = o.target_type AND s.target_id = o.target_id
      LEFT JOIN proposals p ON p.id = o.pid
      LEFT JOIN proposal_attachments a ON o.target_type = 'attachment' AND a.bucket_key = o.target_id
      LEFT JOIN comments c ON o.target_type = 'comment' AND c.id::text = o.target_id
     ORDER BY o.sev DESC, o.first_at ASC
     LIMIT 200
  `) as QueueRow[]
}

export async function queueStats(): Promise<{ open: number; auto_blurred_today: number }> {
  const rows = (await getSql()`
    SELECT
      (SELECT COUNT(*)::int FROM moderation_reports WHERE status = 'open') AS open,
      (SELECT COUNT(*)::int FROM moderation_state
        WHERE source = 'automatic' AND state = 'blurred'
          AND updated_at > NOW() - INTERVAL '1 day') AS auto_blurred_today
  `) as { open: number; auto_blurred_today: number }[]
  return rows[0] ?? { open: 0, auto_blurred_today: 0 }
}

// ---- posting suspension --------------------------------------------------------

/** When a wallet's posting pause ends, or null when it may post. */
export async function getSuspension(publicKey: string): Promise<Date | null> {
  const rows = (await getSql()`
    SELECT until FROM moderation_suspensions
     WHERE public_key = ${publicKey} AND until > NOW()
     LIMIT 1
  `) as { until: Date }[]
  return rows[0] ? new Date(rows[0].until) : null
}

export async function setSuspension(publicKey: string, until: Date | null, by: string): Promise<void> {
  const sql = getSql()
  if (!until) {
    await sql`DELETE FROM moderation_suspensions WHERE public_key = ${publicKey}`
    return
  }
  await sql`
    INSERT INTO moderation_suspensions (public_key, until, created_by)
    VALUES (${publicKey}, ${until}, ${by})
    ON CONFLICT (public_key) DO UPDATE SET until = EXCLUDED.until, created_by = EXCLUDED.created_by
  `
}

// ---- settings and scan usage (scripts/012_moderation_settings.sql) ------------

export async function getSetting(key: string): Promise<unknown> {
  const rows = (await getSql()`
    SELECT value FROM moderation_settings WHERE key = ${key} LIMIT 1
  `) as { value: unknown }[]
  return rows[0]?.value ?? null
}

export async function saveSetting(key: string, value: unknown, by: string): Promise<void> {
  await getSql()`
    INSERT INTO moderation_settings (key, value, updated_by, updated_at)
    VALUES (${key}, ${JSON.stringify(value)}, ${by}, NOW())
    ON CONFLICT (key) DO UPDATE
      SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = NOW()
  `
}

/**
 * Claim a once-per-window slot kept as a moderation_settings row: true when
 * this call claimed it (no row yet, or the last claim is at least `seconds`
 * old). One statement, so two servers can't both claim the same slot.
 */
export async function claimSettingSlot(key: string, seconds: number, by: string): Promise<boolean> {
  const window = `${Math.max(0, Math.floor(seconds))} seconds`
  const rows = (await getSql()`
    INSERT INTO moderation_settings (key, value, updated_by, updated_at)
    VALUES (${key}, ${JSON.stringify({ at: new Date().toISOString() })}, ${by}, NOW())
    ON CONFLICT (key) DO UPDATE
      SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = NOW()
      WHERE moderation_settings.updated_at <= NOW() - ${window}::interval
    RETURNING key
  `) as unknown[]
  return rows.length > 0
}

// ---- status checks (admins' Status tab) ----------------------------------------

export async function pingDatabase(): Promise<void> {
  await getSql()`SELECT 1`
}

type ModerationSchema = {
  /** Tables from 011_moderation.sql, all present. */
  moderation: boolean
  /** Tables from 012_moderation_settings.sql, both present. */
  settings: boolean
  /** Both proposal foreign keys are ON DELETE SET NULL (013_moderation_keep_state.sql). */
  keepState: boolean
  /** proposals and moderation_actions say their referenda pallet (014_fellowship_referenda.sql). */
  fellowship: boolean
  /** proposals.proposer_signature is gone (015_drop_proposer_signature.sql). */
  signatureDropped: boolean
  /** moderation_state.quarantine_key exists (016_moderation_quarantine.sql). */
  quarantine: boolean
  /** Migration files the `_migrations` ledger lists; null when there is no ledger. */
  ledger: string[] | null
}

/**
 * Which of migrations 011-016 are in place, judged by the tables, columns
 * and constraints themselves: migrations applied by hand leave no ledger rows.
 */
export async function moderationSchema(): Promise<ModerationSchema> {
  const sql = getSql()
  const rows = (await sql`
    SELECT
      (to_regclass('moderation_roles') IS NOT NULL
        AND to_regclass('moderation_state') IS NOT NULL
        AND to_regclass('moderation_actions') IS NOT NULL
        AND to_regclass('moderation_reports') IS NOT NULL
        AND to_regclass('moderation_suspensions') IS NOT NULL) AS moderation,
      (to_regclass('moderation_settings') IS NOT NULL
        AND to_regclass('moderation_scan_usage') IS NOT NULL) AS settings,
      (SELECT COUNT(*)::int FROM pg_constraint
        WHERE contype = 'f' AND confdeltype = 'n'
          AND ((conrelid = to_regclass('moderation_state')
                AND conname = 'moderation_state_proposal_id_fkey')
            OR (conrelid = to_regclass('moderation_reports')
                AND conname = 'moderation_reports_proposal_id_fkey'))) AS set_null,
      (SELECT COUNT(*)::int FROM information_schema.columns
        WHERE column_name = 'referenda_pallet'
          AND table_name IN ('proposals', 'moderation_actions')) AS pallet_columns,
      EXISTS (SELECT 1 FROM information_schema.columns
        WHERE table_name = 'moderation_state'
          AND column_name = 'quarantine_key') AS quarantine,
      (to_regclass('proposals') IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM information_schema.columns
          WHERE table_name = 'proposals'
            AND column_name = 'proposer_signature')) AS signature_dropped,
      to_regclass('_migrations') IS NOT NULL AS ledger
  `) as {
    moderation: boolean
    settings: boolean
    set_null: number
    pallet_columns: number
    signature_dropped: boolean
    quarantine: boolean
    ledger: boolean
  }[]
  const r = rows[0] ?? {
    moderation: false,
    settings: false,
    set_null: 0,
    pallet_columns: 0,
    signature_dropped: false,
    quarantine: false,
    ledger: false,
  }
  let ledger: string[] | null = null
  if (r.ledger) {
    const files = (await sql`
      SELECT filename FROM _migrations WHERE filename ~ '^01[1-6]_' ORDER BY filename
    `) as { filename: string }[]
    ledger = files.map((f) => f.filename)
  }
  return {
    moderation: r.moderation,
    settings: r.settings,
    keepState: r.set_null === 2,
    fellowship: r.pallet_columns === 2,
    signatureDropped: r.signature_dropped,
    quarantine: r.quarantine,
    ledger,
  }
}

type ScanKindName = "images" | "pdfs" | "proposals" | "comments"

/**
 * Count one check against today's limit (UTC) before it is sent. Counted up
 * front, so concurrent checks can't all slip under the limit and a check
 * that times out still counts; a refused reservation is taken back, so the
 * count never runs past the limit. Proposal text and comments may use at
 * most half of the limit, so uploads always keep the other half.
 */
export async function reserveScanCheck(
  model: string,
  kind: ScanKindName,
  limit: number,
): Promise<boolean> {
  const sql = getSql()
  await sql`
    INSERT INTO moderation_scan_usage (day, model, kind, checks)
    VALUES ((NOW() AT TIME ZONE 'UTC')::date, ${model}, ${kind}, 1)
    ON CONFLICT (day, model, kind) DO UPDATE
      SET checks = moderation_scan_usage.checks + 1
  `
  // Counted from here on: if the totals can't be read, refuse rather than
  // let a check past the limit.
  try {
    const rows = (await sql`
      SELECT COALESCE(SUM(checks), 0)::int AS total,
             COALESCE(SUM(checks) FILTER (WHERE kind IN ('proposals', 'comments')), 0)::int AS text
        FROM moderation_scan_usage
       WHERE day = (NOW() AT TIME ZONE 'UTC')::date
    `) as { total: number; text: number }[]
    const { total, text } = rows[0] ?? { total: 0, text: 0 }
    const isText = kind === "proposals" || kind === "comments"
    if (total <= limit && (!isText || text <= Math.floor(limit / 2))) return true
  } catch {
    // Refused below.
  }
  await sql`
    UPDATE moderation_scan_usage SET checks = GREATEST(checks - 1, 0)
     WHERE day = (NOW() AT TIME ZONE 'UTC')::date AND model = ${model} AND kind = ${kind}
  `.catch(() => undefined)
  return false
}

/** Add the tokens a finished check used (its check is already counted). */
export async function addScanTokens(a: {
  model: string
  kind: ScanKindName
  inputTokens: number
  outputTokens: number
}): Promise<void> {
  await getSql()`
    INSERT INTO moderation_scan_usage (day, model, kind, checks, input_tokens, output_tokens)
    VALUES ((NOW() AT TIME ZONE 'UTC')::date, ${a.model}, ${a.kind}, 0, ${a.inputTokens}, ${a.outputTokens})
    ON CONFLICT (day, model, kind) DO UPDATE
      SET input_tokens = moderation_scan_usage.input_tokens + EXCLUDED.input_tokens,
          output_tokens = moderation_scan_usage.output_tokens + EXCLUDED.output_tokens
  `
}

export async function scanChecksToday(): Promise<number> {
  const rows = (await getSql()`
    SELECT COALESCE(SUM(checks), 0)::int AS n FROM moderation_scan_usage
     WHERE day = (NOW() AT TIME ZONE 'UTC')::date
  `) as { n: number }[]
  return rows[0]?.n ?? 0
}

type ScanUsageRow = {
  model: string
  kind: string
  checks: number
  input_tokens: number
  output_tokens: number
}

/** Usage per model and kind since the first day of the current month (UTC). */
export async function scanUsageThisMonth(): Promise<ScanUsageRow[]> {
  return (await getSql()`
    SELECT model, kind,
           SUM(checks)::int AS checks,
           SUM(input_tokens)::float8 AS input_tokens,
           SUM(output_tokens)::float8 AS output_tokens
      FROM moderation_scan_usage
     WHERE day >= date_trunc('month', NOW() AT TIME ZONE 'UTC')::date
     GROUP BY model, kind
     ORDER BY model, kind
  `) as ScanUsageRow[]
}
