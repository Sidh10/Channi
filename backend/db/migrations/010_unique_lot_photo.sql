-- 010: One uploaded photo backs at most one lot (decisions.md D32). Before this, image_sha256 on
-- photo_scans was not unique, so the same clean photo could back many lots through new scans.
-- The scan stays repeatable (an unused photo may be scanned again, and saved answers, D31, still
-- work); what is unique is the photo's hash across LOTS. Illustrated samples have no hash and are
-- not limited: they are labelled demo inputs, not evidence. Exact bytes only: a re-encoded or
-- re-taken photo has a different hash, so this stops copy-paste reuse, not staged photos.
ALTER TABLE lots ADD COLUMN photo_image_sha256 TEXT;

-- Filled by the database from the cited scan, never by the caller.
CREATE FUNCTION lots_set_photo_hash() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.photo_scan_id IS NULL THEN
    NEW.photo_image_sha256 := NULL;
  ELSE
    SELECT image_sha256 INTO NEW.photo_image_sha256 FROM photo_scans WHERE id = NEW.photo_scan_id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER lots_set_photo_hash BEFORE INSERT OR UPDATE OF photo_scan_id, photo_image_sha256 ON lots
  FOR EACH ROW EXECUTE FUNCTION lots_set_photo_hash();

-- Existing lots: the earliest lot per photo keeps the hash; any later reuse stays NULL (recorded,
-- not rewritten), so this migration cannot fail on old demo data.
UPDATE lots l SET photo_image_sha256 = s.image_sha256
FROM photo_scans s
WHERE s.id = l.photo_scan_id AND s.image_sha256 IS NOT NULL
  AND l.id = (SELECT min(l2.id) FROM lots l2 JOIN photo_scans s2 ON s2.id = l2.photo_scan_id
              WHERE s2.image_sha256 = s.image_sha256);

CREATE UNIQUE INDEX lots_photo_image_sha256_key ON lots (photo_image_sha256) WHERE photo_image_sha256 IS NOT NULL;
