-- 017_alerts.sql
--
-- Alerts: who wants to hear about what (profiles, follows), where it goes
-- (the bell in the page, push on a device, a Telegram chat), what happened
-- on the chain (events) and what was delivered (deliveries).
--
-- An alert profile needs no account. It is opened by a random secret in an
-- HttpOnly cookie, stored here only as its sha256 (alert_devices). Linking a
-- wallet is optional and joins the profiles of several browsers.
--
-- Additive only, so it can be applied before or after the deploy: without
-- these tables the alert routes answer 503 and the rest of the site is
-- unaffected. Apply with `pnpm db:migrate`. Idempotent.

CREATE TABLE IF NOT EXISTS alert_profiles (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Public key (hex) of the linked wallet, NULL while anonymous.
  public_key   TEXT UNIQUE,
  -- The switches of Account > Notifications (lib/alerts/settings.ts).
  settings     JSONB NOT NULL DEFAULT '{}'::jsonb,
  time_zone    TEXT NOT NULL DEFAULT 'UTC',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- One row per browser or installed app that opened a profile.
CREATE TABLE IF NOT EXISTS alert_devices (
  token_hash   TEXT PRIMARY KEY,
  profile_id   UUID NOT NULL REFERENCES alert_profiles(id) ON DELETE CASCADE,
  label        TEXT NOT NULL DEFAULT '',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS alert_devices_profile_idx ON alert_devices (profile_id);

-- The Alerts button on a referendum: which of its events this profile wants.
CREATE TABLE IF NOT EXISTS alert_follows (
  profile_id       UUID NOT NULL REFERENCES alert_profiles(id) ON DELETE CASCADE,
  network          TEXT NOT NULL,
  referendum_index INTEGER NOT NULL,
  kinds            JSONB NOT NULL DEFAULT '{}'::jsonb,
  -- 'button', 'vote' (followed at the first vote) or 'own' (own proposal).
  source           TEXT NOT NULL DEFAULT 'button',
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (profile_id, network, referendum_index)
);
CREATE INDEX IF NOT EXISTS alert_follows_referendum_idx
  ON alert_follows (network, referendum_index);

-- A linked Telegram chat. A chat belongs to one profile.
CREATE TABLE IF NOT EXISTS alert_telegram (
  profile_id UUID PRIMARY KEY REFERENCES alert_profiles(id) ON DELETE CASCADE,
  chat_id    TEXT NOT NULL UNIQUE,
  name       TEXT NOT NULL DEFAULT '',
  username   TEXT,
  -- /stop in the chat pauses; /start resumes. The link stays.
  paused     BOOLEAN NOT NULL DEFAULT FALSE,
  -- Telegram refused the last message (the bot was blocked).
  blocked    BOOLEAN NOT NULL DEFAULT FALSE,
  linked_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- One-time codes for linking a chat. The chat fills in who asked
-- (chat_id, name); the website then confirms or refuses.
CREATE TABLE IF NOT EXISTS alert_link_codes (
  code_hash     TEXT PRIMARY KEY,
  profile_id    UUID NOT NULL REFERENCES alert_profiles(id) ON DELETE CASCADE,
  expires_at    TIMESTAMPTZ NOT NULL,
  chat_id       TEXT,
  chat_name     TEXT,
  chat_username TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS alert_link_codes_profile_idx ON alert_link_codes (profile_id);

CREATE TABLE IF NOT EXISTS alert_push_subscriptions (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id  UUID NOT NULL REFERENCES alert_profiles(id) ON DELETE CASCADE,
  endpoint    TEXT NOT NULL UNIQUE,
  p256dh      TEXT NOT NULL,
  auth        TEXT NOT NULL,
  label       TEXT NOT NULL DEFAULT '',
  failures    INTEGER NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_ok_at  TIMESTAMPTZ,
  -- Set once the device itself reported that a test alert arrived.
  verified_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS alert_push_profile_idx ON alert_push_subscriptions (profile_id);

-- A test alert carries a single-use token; the device reports it back.
CREATE TABLE IF NOT EXISTS alert_push_tests (
  token_hash      TEXT PRIMARY KEY,
  subscription_id UUID NOT NULL REFERENCES alert_push_subscriptions(id) ON DELETE CASCADE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  arrived_at      TIMESTAMPTZ
);

-- What happened. dedupe_key makes a repeated detector tick harmless.
CREATE TABLE IF NOT EXISTS alert_events (
  id               BIGSERIAL PRIMARY KEY,
  network          TEXT NOT NULL,
  kind             TEXT NOT NULL,
  referendum_index INTEGER,
  payload          JSONB NOT NULL DEFAULT '{}'::jsonb,
  block_number     BIGINT,
  dedupe_key       TEXT NOT NULL UNIQUE,
  -- Set once the event was matched against the profiles.
  routed_at        TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS alert_events_unrouted_idx ON alert_events (id) WHERE routed_at IS NULL;
CREATE INDEX IF NOT EXISTS alert_events_created_idx ON alert_events (created_at);

-- One row per event, profile and channel. The bell reads its rows here.
CREATE TABLE IF NOT EXISTS alert_deliveries (
  id         BIGSERIAL PRIMARY KEY,
  event_id   BIGINT NOT NULL REFERENCES alert_events(id) ON DELETE CASCADE,
  profile_id UUID NOT NULL REFERENCES alert_profiles(id) ON DELETE CASCADE,
  channel    TEXT NOT NULL CHECK (channel IN ('bell', 'push', 'telegram')),
  status     TEXT NOT NULL DEFAULT 'pending'
             CHECK (status IN ('pending', 'sent', 'failed', 'skipped')),
  -- Held back until then (quiet hours).
  not_before TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  attempts   INTEGER NOT NULL DEFAULT 0,
  sent_at    TIMESTAMPTZ,
  read_at    TIMESTAMPTZ,
  error      TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (event_id, profile_id, channel)
);
CREATE INDEX IF NOT EXISTS alert_deliveries_inbox_idx
  ON alert_deliveries (profile_id, id DESC) WHERE channel = 'bell';
CREATE INDEX IF NOT EXISTS alert_deliveries_pending_idx
  ON alert_deliveries (not_before) WHERE status = 'pending' AND channel <> 'bell';

-- Where the detector stands, per network and source ('blocks', 'comments').
-- lease_until keeps two ticks from running at once.
CREATE TABLE IF NOT EXISTS alert_cursors (
  network     TEXT NOT NULL,
  source      TEXT NOT NULL,
  position    BIGINT NOT NULL DEFAULT 0,
  lease_until TIMESTAMPTZ,
  last_ok_at  TIMESTAMPTZ,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (network, source)
);

-- Server keys made on first use (the push key pair). Rotating the push key
-- orphans every subscription, so it is never rotated silently.
CREATE TABLE IF NOT EXISTS alert_keys (
  name       TEXT PRIMARY KEY,
  value      JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Telegram update ids already handled, so a repeated delivery is dropped.
CREATE TABLE IF NOT EXISTS alert_telegram_updates (
  update_id  BIGINT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
