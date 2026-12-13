-- 007: Photo scans (decisions.md D24). A photo scan produces a contamination ESTIMATE that feeds the
-- unchanged rule-based banding (D15). The estimate is stored server-side so a lot can cite the scan
-- it came from, instead of trusting a source label sent by the browser.
CREATE TABLE photo_scans (
  id                 SERIAL PRIMARY KEY,
  -- demo_sample: a bundled, illustrated sample with a fixed item list (no model runs).
  -- vision_llm: item list returned by a general-purpose vision model; not a validated classifier.
  source             TEXT NOT NULL CHECK (source IN ('demo_sample', 'vision_llm')),
  declared_stream    TEXT NOT NULL,
  -- Share of counted items that don't belong to the declared stream: by item COUNT, not weight.
  contamination_pct  NUMERIC(5,2) NOT NULL CHECK (contamination_pct BETWEEN 0 AND 100),
  items              JSONB NOT NULL,
  sample_id          TEXT,
  model              TEXT,
  image_sha256       TEXT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((source = 'demo_sample') = (sample_id IS NOT NULL)),
  CHECK ((source = 'vision_llm') = (model IS NOT NULL AND image_sha256 IS NOT NULL))
);

-- Scans are evidence: immutable and undeletable once written (same row-level scope as D9).
CREATE FUNCTION photo_scans_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'photo_scans rows are immutable (decisions.md D24)';
END $$;
CREATE TRIGGER photo_scans_no_update BEFORE UPDATE OR DELETE ON photo_scans
  FOR EACH ROW EXECUTE FUNCTION photo_scans_immutable();

-- A lot may cite at most one scan, and a scan backs at most one lot.
ALTER TABLE lots ADD COLUMN photo_scan_id INTEGER UNIQUE REFERENCES photo_scans(id);
