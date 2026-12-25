-- 017: Random spot checks of the declared band (decisions.md D47).
-- (Numbered 017 because open PR 22 already uses 016.)
--
-- The band of most lots is declared at handover (the slider estimate). A placeholder share of those
-- lots is drawn for a spot check when the lot is created: the draw comes from a hash of the lot code,
-- which is random (lots.js), so nobody can choose which lots are checked and anyone can recompute it.
-- A drawn lot's credit can't become tradable until its spot check is recorded. A spot check that
-- finds a worse band than the declared one opens a LOT-LEVEL audit flag (check_type 'spot_check')
-- that holds only that lot, through the same inspect / confirm / clear workflow as the MRF receipt
-- flag (D33, migration 011). A lot whose band came from a photo scan at entry is not drawn.
--
-- SIMULATED: in this demo the operator types the inspector's contamination estimate in. No inspector,
-- MRF system or custody chain exists (SPEC "Out of scope"); this shows the mechanism, not evidence.

ALTER TABLE lots
  ADD COLUMN spot_check_selected BOOLEAN NOT NULL DEFAULT false,
  -- The draw rate used for this lot (placeholder), kept so a later rate change can't re-judge it.
  ADD COLUMN spot_check_rate NUMERIC(4,3) CHECK (spot_check_rate >= 0 AND spot_check_rate <= 1);

-- The draw is part of the record: fixed at creation like the label fields (migration 013).
CREATE FUNCTION lots_spot_check_fixed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.spot_check_selected, NEW.spot_check_rate) IS DISTINCT FROM (OLD.spot_check_selected, OLD.spot_check_rate) THEN
    RAISE EXCEPTION 'lot % spot-check draw is fixed at creation', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER lots_spot_check_fixed BEFORE UPDATE ON lots
  FOR EACH ROW EXECUTE FUNCTION lots_spot_check_fixed();

-- Lot-level flags may now also come from a spot check.
ALTER TABLE audit_flags DROP CONSTRAINT audit_flags_scope;
ALTER TABLE audit_flags ADD CONSTRAINT audit_flags_scope CHECK (
     (lot_id IS NULL AND audit_run_id IS NOT NULL AND check_type NOT IN ('mrf_receipt', 'spot_check'))
  OR (lot_id IS NOT NULL AND audit_run_id IS NULL AND check_type IN ('mrf_receipt', 'spot_check'))
);

CREATE TABLE spot_checks (
  id                SERIAL PRIMARY KEY,
  lot_id            INTEGER NOT NULL UNIQUE REFERENCES lots(id),
  -- The lot's band when checked, and what the check found, as computed then.
  declared_band     TEXT NOT NULL CHECK (declared_band IN ('clean', 'mixed', 'heavily_contaminated')),
  found_band        TEXT NOT NULL CHECK (found_band IN ('clean', 'mixed', 'heavily_contaminated')),
  contamination_pct NUMERIC(5,2) NOT NULL CHECK (contamination_pct >= 0 AND contamination_pct <= 100),
  worse             BOOLEAN NOT NULL,
  -- The lot-level flag a worse finding opened; set exactly when the finding is worse.
  flag_id           INTEGER UNIQUE REFERENCES audit_flags(id),
  source            TEXT NOT NULL DEFAULT 'simulated' CHECK (source = 'simulated'),
  data_origin       TEXT NOT NULL DEFAULT 'synthetic' CHECK (data_origin = 'synthetic'),
  checked_at        TIMESTAMPTZ NOT NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT spot_checks_flag CHECK (worse = (flag_id IS NOT NULL))
);

CREATE FUNCTION spot_checks_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'spot checks are immutable (% rejected)', TG_OP
    USING ERRCODE = 'check_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER spot_checks_immutable
  BEFORE UPDATE OR DELETE ON spot_checks
  FOR EACH ROW EXECUTE FUNCTION spot_checks_immutable();
