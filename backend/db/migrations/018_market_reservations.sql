-- 018: Buyer view, simulated reservations of tradable lots (decisions.md D49; tasklist T34).
-- Numbered 018 because open PR 22 holds 016 and PR 24 took 017.
--
-- A buyer (bulk waste generator, recycler, or producer with plastic EPR targets) can reserve a lot
-- whose credit is tradable, then mark it bought. SIMULATED: the buyer ID is synthetic, no price is
-- set, no money moves and no payout is written. Buying does not change the credit's state (D9 keeps
-- tradable terminal). Like D9 the trigger keeps the demo honest; it is not a security boundary.
--
--   reserved --> purchased | cancelled      (purchased and cancelled are terminal)
--
-- At most one live (reserved or purchased) reservation per credit; a cancelled one frees the lot.

CREATE TABLE market_reservations (
  id                SERIAL PRIMARY KEY,
  credit_id         INTEGER NOT NULL REFERENCES credits(id),
  buyer_kind        TEXT NOT NULL CHECK (buyer_kind IN ('bulk_generator', 'recycler', 'producer')),
  -- Synthetic only, so no real company name is typed on stage.
  buyer_ref         TEXT NOT NULL CHECK (buyer_ref ~ '^SYN-BUYER-[0-9]{4,6}$'),
  status            TEXT NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved', 'purchased', 'cancelled')),
  source            TEXT NOT NULL DEFAULT 'simulated' CHECK (source = 'simulated'),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  status_changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX market_reservations_one_live ON market_reservations (credit_id)
  WHERE status IN ('reserved', 'purchased');

CREATE FUNCTION market_reservations_validate_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  st credit_state;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'market reservations cannot be deleted (reservation %)', OLD.id USING ERRCODE = 'check_violation';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'reserved' THEN
      RAISE EXCEPTION 'market reservations must start reserved (got %)', NEW.status USING ERRCODE = 'check_violation';
    END IF;
    SELECT state INTO st FROM credits WHERE id = NEW.credit_id FOR SHARE;
    IF st IS DISTINCT FROM 'tradable' THEN
      RAISE EXCEPTION 'credit % is not tradable (%); only audited, tradable lots can be reserved', NEW.credit_id, st
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF (NEW.id, NEW.credit_id, NEW.buyer_kind, NEW.buyer_ref, NEW.source, NEW.created_at)
     IS DISTINCT FROM (OLD.id, OLD.credit_id, OLD.buyer_kind, OLD.buyer_ref, OLD.source, OLD.created_at) THEN
    RAISE EXCEPTION 'market reservation % is immutable apart from its status', OLD.id USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status <> OLD.status AND NOT (OLD.status = 'reserved' AND NEW.status IN ('purchased', 'cancelled')) THEN
    RAISE EXCEPTION 'illegal market reservation transition: % -> %', OLD.status, NEW.status USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status <> OLD.status THEN
    NEW.status_changed_at := now();
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER market_reservations_validate BEFORE INSERT OR UPDATE OR DELETE ON market_reservations
  FOR EACH ROW EXECUTE FUNCTION market_reservations_validate_change();
