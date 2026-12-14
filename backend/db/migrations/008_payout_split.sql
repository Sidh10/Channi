-- 008: Earn-as-you-Sort payout split (decisions.md D26). Each simulated payout (006) is split into
-- a flat part and a purity premium, the premium shared picker / generator / platform. Still a
-- sandbox stub: no rail, no money. Shares are placeholders until the credit spec is confirmed.
CREATE TABLE stub_payout_shares (
  id             SERIAL PRIMARY KEY,
  payout_id      INTEGER NOT NULL REFERENCES stub_payouts(id),
  role           TEXT NOT NULL CHECK (role IN ('flat', 'picker_premium', 'generator_premium', 'platform_premium')),
  recipient_ref  TEXT NOT NULL,
  -- Share of the premium (NULL for the flat part, which isn't a share of anything).
  premium_pct    NUMERIC(5,2) CHECK (premium_pct BETWEEN 0 AND 100),
  amount_inr     NUMERIC(14,2) NOT NULL CHECK (amount_inr >= 0),
  status         TEXT NOT NULL DEFAULT 'simulated' CHECK (status = 'simulated'),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (payout_id, role),
  CHECK ((role = 'flat') = (premium_pct IS NULL))
);

-- Shares are a record of what was simulated: no edits or deletes (row-level scope, as D9).
CREATE FUNCTION stub_payout_shares_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'stub_payout_shares rows are immutable (decisions.md D26)';
END $$;
CREATE TRIGGER stub_payout_shares_no_update BEFORE UPDATE OR DELETE ON stub_payout_shares
  FOR EACH ROW EXECUTE FUNCTION stub_payout_shares_immutable();

-- At commit, a split payout's shares must add up to the payout exactly. Payouts recorded before
-- this migration have no shares and are left alone.
CREATE FUNCTION stub_payout_shares_sum_check() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE total NUMERIC; expected NUMERIC;
BEGIN
  SELECT sum(amount_inr) INTO total FROM stub_payout_shares WHERE payout_id = NEW.payout_id;
  SELECT amount_inr INTO expected FROM stub_payouts WHERE id = NEW.payout_id;
  IF total IS DISTINCT FROM expected THEN
    RAISE EXCEPTION 'payout % shares sum to % but the payout is %', NEW.payout_id, total, expected;
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER stub_payout_shares_sum AFTER INSERT ON stub_payout_shares
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION stub_payout_shares_sum_check();
