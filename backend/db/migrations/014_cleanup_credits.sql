-- 014: Cleanup credits for low-value waste (decisions.md D40; rules from D27).
-- A second ledger beside material credits, for waste with little or no recycling value
-- (multilayer packaging, other low-value plastic, mixed litter). It has its own unit: kg RECEIVED at
-- an end-of-life facility. It is never added to clean-equivalent kg, never enters ward_tonnage_logs
-- (so the audit and beat 2 are unchanged) and is never an EPR certificate.
--
-- * cleanup_lots: what a collector says they collected. SYNTHETIC (typed in for the demo).
-- * cleanup_receipts: at most one per lot, immutable, source = 'simulated' only (no weighbridge,
--   facility system or custody trail: SPEC "Out of scope"). Stores the reconciliation as computed.
-- * cleanup_credits: one per lot. No credit kg until a receipt exists. A receipt short of the
--   collected weight by more than the placeholder tolerance holds the credit for inspection.
--   States: awaiting_receipt -> verified | held; held -> verified | rejected. verified and
--   rejected are terminal. credit_kg = received_kg x site_factor (placeholder 1.0), set only when
--   verified. Like D9, the triggers keep the demo honest; they are not a security boundary.

CREATE TABLE cleanup_lots (
  id            SERIAL PRIMARY KEY,
  lot_code      TEXT NOT NULL UNIQUE,
  ward_id       INTEGER NOT NULL REFERENCES wards(id),
  waste_kind    TEXT NOT NULL CHECK (waste_kind IN ('multilayer_packaging', 'other_low_value_plastic', 'mixed_litter')),
  collected_kg  NUMERIC(10,2) NOT NULL CHECK (collected_kg > 0),
  collector_ref TEXT,
  data_origin   TEXT NOT NULL DEFAULT 'synthetic' CHECK (data_origin = 'synthetic'),
  collected_at  TIMESTAMPTZ NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE cleanup_receipts (
  id               SERIAL PRIMARY KEY,
  cleanup_lot_id   INTEGER NOT NULL UNIQUE REFERENCES cleanup_lots(id),
  facility_kind    TEXT NOT NULL CHECK (facility_kind IN ('co_processing', 'waste_to_energy', 'registered_recycler')),
  received_kg      NUMERIC(10,2) NOT NULL CHECK (received_kg > 0),
  collected_kg     NUMERIC(10,2) NOT NULL CHECK (collected_kg > 0),
  -- (collected - received) / collected, in %. Negative = the facility received more.
  shortfall_pct    NUMERIC(9,2) NOT NULL,
  tolerance_pct    NUMERIC(5,2) NOT NULL CHECK (tolerance_pct >= 0),
  within_tolerance BOOLEAN NOT NULL,
  source           TEXT NOT NULL DEFAULT 'simulated' CHECK (source = 'simulated'),
  data_origin      TEXT NOT NULL DEFAULT 'synthetic' CHECK (data_origin = 'synthetic'),
  received_at      TIMESTAMPTZ NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT cleanup_receipts_outcome CHECK (within_tolerance = (shortfall_pct <= tolerance_pct))
);

CREATE FUNCTION cleanup_receipts_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'cleanup receipts are immutable (% rejected)', TG_OP
    USING ERRCODE = 'check_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER cleanup_receipts_immutable
  BEFORE UPDATE OR DELETE ON cleanup_receipts
  FOR EACH ROW EXECUTE FUNCTION cleanup_receipts_immutable();

CREATE TABLE cleanup_credits (
  id             SERIAL PRIMARY KEY,
  cleanup_lot_id INTEGER NOT NULL UNIQUE REFERENCES cleanup_lots(id),
  state          TEXT NOT NULL DEFAULT 'awaiting_receipt'
                 CHECK (state IN ('awaiting_receipt', 'held', 'verified', 'rejected')),
  site_factor    NUMERIC(3,2) NOT NULL DEFAULT 1.00 CHECK (site_factor = 1.00),
  credit_kg      NUMERIC(10,2),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT cleanup_credits_kg CHECK ((state = 'verified') = (credit_kg IS NOT NULL))
);

CREATE FUNCTION cleanup_credits_validate_change() RETURNS trigger AS $$
DECLARE
  r cleanup_receipts%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'cleanup credits cannot be deleted (credit %)', OLD.id USING ERRCODE = 'check_violation';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.state <> 'awaiting_receipt' THEN
      RAISE EXCEPTION 'cleanup credits must start awaiting_receipt (got %)', NEW.state USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF (NEW.id, NEW.cleanup_lot_id, NEW.site_factor, NEW.created_at)
     IS DISTINCT FROM (OLD.id, OLD.cleanup_lot_id, OLD.site_factor, OLD.created_at) THEN
    RAISE EXCEPTION 'cleanup credit % is immutable apart from its state', OLD.id USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.state = OLD.state THEN
    IF NEW.credit_kg IS DISTINCT FROM OLD.credit_kg THEN
      RAISE EXCEPTION 'cleanup credit % kg changes only with its state', OLD.id USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF NOT ((OLD.state = 'awaiting_receipt' AND NEW.state IN ('verified', 'held'))
       OR (OLD.state = 'held' AND NEW.state IN ('verified', 'rejected'))) THEN
    RAISE EXCEPTION 'illegal cleanup credit transition: % -> %', OLD.state, NEW.state USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO r FROM cleanup_receipts WHERE cleanup_lot_id = NEW.cleanup_lot_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'cleanup credit % needs a facility receipt before it can move', OLD.id USING ERRCODE = 'check_violation';
  END IF;
  -- Straight from awaiting_receipt: verified only within tolerance, held only outside it.
  IF OLD.state = 'awaiting_receipt' AND (NEW.state = 'verified') <> r.within_tolerance THEN
    RAISE EXCEPTION 'cleanup credit % must follow its receipt (within tolerance: %)', OLD.id, r.within_tolerance
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.state = 'verified' AND NEW.credit_kg <> round(r.received_kg * NEW.site_factor, 2) THEN
    RAISE EXCEPTION 'cleanup credit % must equal the receipt weight x site factor (%), got %',
      OLD.id, round(r.received_kg * NEW.site_factor, 2), NEW.credit_kg USING ERRCODE = 'check_violation';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER cleanup_credits_validate_change
  BEFORE INSERT OR UPDATE OR DELETE ON cleanup_credits
  FOR EACH ROW EXECUTE FUNCTION cleanup_credits_validate_change();
