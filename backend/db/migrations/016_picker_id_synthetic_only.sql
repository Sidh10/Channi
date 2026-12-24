-- 016: the picker ID accepts only the anonymised synthetic format SYN-WP- and 4-6 digits
-- (decisions.md D39, amended 2026-12-24; tasklist T32).
--
-- Migration 013 checked only the shape (3-32 upper-case letters, digits, hyphens), so a real name
-- such as RAMESH, a phone number or an ID-card number could be stored, printed on the lot's QR
-- label and used as the simulated payout recipient. The API now refuses those with a 400; this
-- constraint is the same rule in the database (row-level guard, same scope as D9).
--
-- NOT VALID: lots written before this migration keep their picker ID (migration 013's trigger fixes
-- it at creation, so an old row can't be corrected in place); every new lot is checked. A demo
-- reset or reseed holds no picker IDs other than SYN-WP-0001. 013 is not edited (D10).

ALTER TABLE lots DROP CONSTRAINT lots_picker_id_check;
ALTER TABLE lots ADD CONSTRAINT lots_picker_id_check
  CHECK (picker_id ~ '^SYN-WP-[0-9]{4,6}$') NOT VALID;
