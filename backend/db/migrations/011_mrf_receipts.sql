-- 011: Simulated MRF-receipt reconciliation per lot (decisions.md D33).
-- The weight the materials recovery facility says it received is compared with the weight the
-- collector declared at scan. In this demo the receipt is SIMULATED: the operator types it in;
-- no weighbridge, MRF system or custody trail exists (SPEC "Out of scope").
--
-- * mrf_receipts: at most one per lot, immutable, source = 'simulated' only. It stores the
--   reconciliation as computed when it was recorded (declared, shortfall, tolerance, outcome), so a
--   later change of the placeholder tolerance can't silently re-judge an old receipt.
-- * A receipt short by more than the tolerance opens a LOT-LEVEL audit flag (check_type
--   'mrf_receipt', lot_id set, no audit run). It goes through the same inspect / confirm / clear
--   workflow and integrity rules as ward flags (D17, migration 005), but holds only its own lot.

ALTER TABLE audit_flags ADD COLUMN lot_id INTEGER REFERENCES lots(id);
ALTER TABLE audit_flags ALTER COLUMN audit_run_id DROP NOT NULL;
ALTER TABLE audit_flags ADD CONSTRAINT audit_flags_scope CHECK (
     (lot_id IS NULL AND audit_run_id IS NOT NULL AND check_type <> 'mrf_receipt')
  OR (lot_id IS NOT NULL AND audit_run_id IS NULL AND check_type = 'mrf_receipt')
);
CREATE INDEX audit_flags_lot_idx ON audit_flags (lot_id) WHERE lot_id IS NOT NULL;

-- Same rules as migration 005, now also freezing lot_id.
CREATE OR REPLACE FUNCTION audit_flags_validate_change() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'open' THEN
      RAISE EXCEPTION 'audit flags must be created open (got %)', NEW.status
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'audit flags cannot be deleted (flag %)', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;

  IF (NEW.id, NEW.audit_run_id, NEW.ward_id, NEW.lot_id, NEW.check_type, NEW.log_entry_id,
      NEW.period_start, NEW.period_end, NEW.score, NEW.details, NEW.created_at)
     IS DISTINCT FROM
     (OLD.id, OLD.audit_run_id, OLD.ward_id, OLD.lot_id, OLD.check_type, OLD.log_entry_id,
      OLD.period_start, OLD.period_end, OLD.score, OLD.details, OLD.created_at) THEN
    RAISE EXCEPTION 'audit flag % is immutable apart from its status', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.status <> OLD.status AND NOT (
       (OLD.status = 'open' AND NEW.status IN ('under_inspection', 'confirmed', 'cleared'))
    OR (OLD.status = 'under_inspection' AND NEW.status IN ('confirmed', 'cleared'))
  ) THEN
    RAISE EXCEPTION 'illegal audit flag status transition: % -> %', OLD.status, NEW.status
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TABLE mrf_receipts (
  id               SERIAL PRIMARY KEY,
  lot_id           INTEGER NOT NULL UNIQUE REFERENCES lots(id),
  received_kg      NUMERIC(10,2) NOT NULL CHECK (received_kg > 0),
  -- The lot's weight at the time of reconciliation, and the outcome, as computed then.
  declared_kg      NUMERIC(10,2) NOT NULL CHECK (declared_kg > 0),
  -- (declared - received) / declared, in %. Negative = the MRF received more than declared.
  shortfall_pct    NUMERIC(9,2) NOT NULL,
  tolerance_pct    NUMERIC(5,2) NOT NULL CHECK (tolerance_pct >= 0),
  within_tolerance BOOLEAN NOT NULL,
  -- The lot-level flag a short receipt opened; set exactly when the receipt is outside tolerance.
  flag_id          INTEGER UNIQUE REFERENCES audit_flags(id),
  source           TEXT NOT NULL DEFAULT 'simulated' CHECK (source = 'simulated'),
  data_origin      TEXT NOT NULL DEFAULT 'synthetic' CHECK (data_origin = 'synthetic'),
  received_at      TIMESTAMPTZ NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT mrf_receipts_outcome CHECK (within_tolerance = (shortfall_pct <= tolerance_pct)),
  CONSTRAINT mrf_receipts_flag CHECK (within_tolerance = (flag_id IS NULL))
);

CREATE FUNCTION mrf_receipts_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'MRF receipts are immutable (% rejected)', TG_OP
    USING ERRCODE = 'check_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER mrf_receipts_immutable
  BEFORE UPDATE OR DELETE ON mrf_receipts
  FOR EACH ROW EXECUTE FUNCTION mrf_receipts_immutable();
