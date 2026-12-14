-- 009: Fast demo reset (decisions.md D30). One row recording the clean SYNTHETIC dataset that the
-- last full seed loaded: what generated it and a fingerprint of its wards and trip rows. Reset
-- then only clears demo activity and the injected rows, and checks the fingerprint; if anything
-- differs it falls back to a full reseed. This table holds bookkeeping, never ward data.
CREATE TABLE demo_seed_state (
  id                SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  seed              BIGINT NOT NULL,
  -- The generate request (seed, params, history) as sent to the engine, to compare like with like.
  request           JSONB NOT NULL,
  -- Hash of the engine's Python sources at seed time: a changed generator forces a full reseed.
  engine_sha256     TEXT NOT NULL,
  wards_md5         TEXT NOT NULL,
  logs_md5          TEXT NOT NULL,
  base_log_max_id   BIGINT NOT NULL,
  window_logs       INTEGER NOT NULL,
  history_logs      INTEGER NOT NULL,
  data_notice       TEXT NOT NULL,
  seeded_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
