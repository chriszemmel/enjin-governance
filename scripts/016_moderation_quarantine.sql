-- 016_moderation_quarantine.sql
--
-- A withheld file (held by the automatic check, hidden or removed by a
-- moderator) must not stay at its public key: the bucket's public r2.dev
-- URL serves any object whose key is known, and /r is only one way in.
-- Such a file is moved to `quarantine/<128 random bits>/<name>`, and this
-- column remembers where, so restoring or deleting it finds it again.
-- NULL means the file is at its public key.
--
-- Apply BEFORE deploying the code that uses it: until then, uploads the
-- check holds are refused with "try again", and hiding a file fails.
--
-- Apply with `pnpm db:migrate`. Idempotent.

ALTER TABLE moderation_state ADD COLUMN IF NOT EXISTS quarantine_key TEXT;
