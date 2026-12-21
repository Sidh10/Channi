-- 013: SWM Rules 2026 source stream and a picker ID on each lot (decisions.md D39; tasklist T7, T8).
--
-- * swm_stream: one of the four source-segregation streams named in the SWM Rules 2026 (wet, dry,
--   sanitary, special care; PIB release PRID 2246814, docs/data-sources.md). Recorded and shown only;
--   banding and pricing don't use it. Existing lots and lots sent without a stream are 'dry', the
--   stream recyclables travel in.
-- * picker_id: the ID of the waste picker who brought the lot. In this demo it is a SYNTHETIC ID
--   typed by the operator, not checked against any registry or portal (no portal linkage, SPEC
--   "Out of scope"). Optional; upper-case letters, digits and hyphens, 3-32 characters.
-- * The printable QR label encodes the lot code, so lot_code, swm_stream and picker_id are fixed at
--   creation (row-level guard, same scope as D9: not a security boundary, and the label is a pointer
--   to the record, not a custody trail).

ALTER TABLE lots
  ADD COLUMN swm_stream TEXT NOT NULL DEFAULT 'dry'
    CONSTRAINT lots_swm_stream_check CHECK (swm_stream IN ('wet', 'dry', 'sanitary', 'special_care')),
  ADD COLUMN picker_id TEXT
    CONSTRAINT lots_picker_id_check CHECK (picker_id ~ '^[A-Z0-9][A-Z0-9-]{2,31}$');

CREATE FUNCTION lots_label_fields_fixed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.lot_code, NEW.swm_stream, NEW.picker_id) IS DISTINCT FROM (OLD.lot_code, OLD.swm_stream, OLD.picker_id) THEN
    RAISE EXCEPTION 'lot % code, SWM stream and picker ID are fixed at creation', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER lots_label_fields_fixed BEFORE UPDATE ON lots
  FOR EACH ROW EXECUTE FUNCTION lots_label_fields_fixed();
