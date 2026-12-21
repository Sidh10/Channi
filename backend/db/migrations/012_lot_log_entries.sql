-- 012: Every lot enters its ward's tonnage log (decisions.md D35; weakness review item 1).
-- Before this, lots were written only to `lots`, and the audit read only `ward_tonnage_logs`, so the
-- lot that earns a credit was never part of the data the audit checked. Now inserting a lot also
-- inserts one trip row (D12: one row = one delivery): the lot's ward, its IST calendar scan date, and
-- its weight in tonnes (NUMERIC(12,3), so 1 kg resolution; a lot under 0.5 kg logs as 0.000 t, which
-- the digit tests skip). The database does this, so no code path can create a lot the audit misses.
--
-- The link lives on lots (lots.log_entry_id -> ward_tonnage_logs), not on the log: TRUNCATE lots ...
-- CASCADE in the demo reset must never cascade into the seeded ward log. The link, weight, ward and
-- scan time are fixed at creation so the lot and its log row can't drift apart (same scope as D9:
-- row-level guard, not a security boundary).

ALTER TABLE lots ADD COLUMN log_entry_id BIGINT UNIQUE REFERENCES ward_tonnage_logs(id);

CREATE FUNCTION lots_log_entry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.log_entry_id IS NOT NULL THEN
      RAISE EXCEPTION 'lots.log_entry_id is set by the database, not the caller'
        USING ERRCODE = 'check_violation';
    END IF;
    INSERT INTO ward_tonnage_logs (ward_id, entry_date, tonnage, data_origin, is_injected_tamper)
    VALUES (NEW.ward_id, (NEW.scanned_at AT TIME ZONE 'Asia/Kolkata')::date, round(NEW.weight_kg / 1000.0, 3),
            NEW.data_origin, false)
    RETURNING id INTO NEW.log_entry_id;
    RETURN NEW;
  END IF;
  IF (NEW.log_entry_id, NEW.ward_id, NEW.weight_kg, NEW.scanned_at, NEW.data_origin)
     IS DISTINCT FROM (OLD.log_entry_id, OLD.ward_id, OLD.weight_kg, OLD.scanned_at, OLD.data_origin) THEN
    RAISE EXCEPTION 'lot % ward, weight, scan time and log entry are fixed at creation', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER lots_log_entry BEFORE INSERT OR UPDATE ON lots
  FOR EACH ROW EXECUTE FUNCTION lots_log_entry();

-- Lots created before this migration (demo activity only): give each its log row, oldest first.
-- New ids land after the seeded rows, so the demo reset still removes them (D30).
DO $$
DECLARE r RECORD;
BEGIN
  ALTER TABLE lots DISABLE TRIGGER lots_log_entry;
  FOR r IN SELECT id, ward_id, weight_kg, scanned_at, data_origin FROM lots WHERE log_entry_id IS NULL ORDER BY id LOOP
    WITH t AS (
      INSERT INTO ward_tonnage_logs (ward_id, entry_date, tonnage, data_origin, is_injected_tamper)
      VALUES (r.ward_id, (r.scanned_at AT TIME ZONE 'Asia/Kolkata')::date, round(r.weight_kg / 1000.0, 3), r.data_origin, false)
      RETURNING id
    )
    UPDATE lots SET log_entry_id = (SELECT id FROM t) WHERE id = r.id;
  END LOOP;
  ALTER TABLE lots ENABLE TRIGGER lots_log_entry;
END $$;

ALTER TABLE lots ALTER COLUMN log_entry_id SET NOT NULL;
