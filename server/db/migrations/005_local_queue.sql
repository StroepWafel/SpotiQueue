-- SpotiQueue-owned ordered queue. Replaces the grace period tables.

CREATE TABLE IF NOT EXISTS queue_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  instance_id UUID NOT NULL REFERENCES instances(id) ON DELETE CASCADE,
  home_position INT NOT NULL,
  track_id TEXT NOT NULL,
  track_uri TEXT NOT NULL,
  track_name TEXT NOT NULL,
  artist_name TEXT NOT NULL,
  album_art TEXT,
  duration_ms INT,
  fingerprint_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'handed_off', 'playing', 'played', 'skipped', 'removed')),
  handed_off_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS queue_items_instance_status_pos_idx
  ON queue_items (instance_id, status, home_position);

CREATE UNIQUE INDEX IF NOT EXISTS queue_items_one_handed_off_per_instance
  ON queue_items (instance_id)
  WHERE status = 'handed_off';

CREATE UNIQUE INDEX IF NOT EXISTS queue_items_one_playing_per_instance
  ON queue_items (instance_id)
  WHERE status = 'playing';

-- Votes may target a local queue row (preferred) while keeping track_id for display.
ALTER TABLE votes ADD COLUMN IF NOT EXISTS queue_item_id UUID REFERENCES queue_items(id) ON DELETE CASCADE;
CREATE UNIQUE INDEX IF NOT EXISTS votes_instance_queue_item_fp_uidx
  ON votes (instance_id, queue_item_id, fingerprint_id)
  WHERE queue_item_id IS NOT NULL;

-- One vote per guest per queue item, so a track queued again can be voted on again.
ALTER TABLE votes DROP CONSTRAINT IF EXISTS votes_instance_id_track_id_fingerprint_id_key;

CREATE TABLE IF NOT EXISTS queue_depth_samples (
  id BIGSERIAL PRIMARY KEY,
  instance_id UUID NOT NULL REFERENCES instances(id) ON DELETE CASCADE,
  sampled_at BIGINT NOT NULL,
  pending INT NOT NULL DEFAULT 0,
  handed_off INT NOT NULL DEFAULT 0,
  playing INT NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS queue_depth_samples_instance_sampled_idx
  ON queue_depth_samples (instance_id, sampled_at);

-- Enforce one active row per track per instance (race-safe dedup on insert).
CREATE UNIQUE INDEX IF NOT EXISTS queue_items_one_active_track_per_instance
  ON queue_items (instance_id, track_id)
  WHERE status IN ('pending', 'handed_off', 'playing');

-- Tie cooldown charges to the queue row that created them (undo refund).
ALTER TABLE queue_attempts ADD COLUMN IF NOT EXISTS queue_item_id UUID
  REFERENCES queue_items(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS queue_attempts_instance_queue_item_idx
  ON queue_attempts (instance_id, queue_item_id)
  WHERE queue_item_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS queue_attempts_instance_timestamp_idx
  ON queue_attempts (instance_id, timestamp);

DROP TABLE IF EXISTS pending_queue_locks;
DROP TABLE IF EXISTS pending_queues;
DELETE FROM instance_config WHERE key IN ('queue_grace_period_enabled', 'queue_grace_period_seconds');
