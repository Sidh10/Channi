-- 015: Cap a cleanup credit at the collected weight (decisions.md D40, amended 2026-12-22).
-- Migration 014 counted whatever weight the simulated facility receipt gave, so a 10 kg lot with a
-- 900 kg receipt earned a 900 kg credit. A cleanup credit is now
--   credit_kg = least(received_kg, collected_kg) x site_factor
-- The receipt itself is unchanged and immutable: it still stores the typed-in weight and the
-- (negative) shortfall, so the over-receipt stays visible. Shortfall handling (held above the 5 %
-- placeholder tolerance) is unchanged. Only the trigger function is replaced; 014 is not edited.
-- Like D9, the trigger keeps the demo honest; it is not a security boundary.

CREATE OR REPLACE FUNCTION cleanup_credits_validate_change() RETURNS trigger AS $$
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
  -- Capped at the collected weight: a receipt above what was collected can't inflate the credit.
  IF NEW.state = 'verified' AND NEW.credit_kg <> round(least(r.received_kg, r.collected_kg) * NEW.site_factor, 2) THEN
    RAISE EXCEPTION 'cleanup credit % must equal the receipt weight, capped at the collected weight, x site factor (%), got %',
      OLD.id, round(least(r.received_kg, r.collected_kg) * NEW.site_factor, 2), NEW.credit_kg USING ERRCODE = 'check_violation';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
