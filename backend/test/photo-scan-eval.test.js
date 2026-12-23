// The photo-scan accuracy harness (decisions.md D43): its summary maths and CSV reading. Pure, no
// model and no database; the harness itself is run by hand with a real key.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatSummary, parseCsv, summarise } from '../scripts/photo-scan-eval.js';

test('parseCsv reads quoted fields with commas and skips comment lines', () => {
  const rows = parseCsv('# note\nid,notes,n\na,"bottles, cans",3\nb,"say ""hi""",4\n');
  assert.deepEqual(rows, [{ id: 'a', notes: 'bottles, cans', n: '3' }, { id: 'b', notes: 'say "hi"', n: '4' }]);
});

test('summarise counts bands, the costly error and estimate error; no-answer rows are not scored', () => {
  const s = summarise([
    { truthBand: 'clean', truthPct: 5, predBand: 'clean', predPct: 0 },
    { truthBand: 'heavily_contaminated', truthPct: 50, predBand: 'clean', predPct: 5 },
    { truthBand: 'mixed', truthPct: 20, predBand: 'heavily_contaminated', predPct: 40 },
    { truthBand: 'clean', truthPct: 0, predBand: null, predPct: null },
  ]);
  assert.equal(s.photos, 4);
  assert.equal(s.scored, 3);
  assert.equal(s.noAnswer, 1);
  assert.equal(s.bandExact, 1);
  assert.equal(s.contaminatedCalledClean, 1);
  assert.equal(s.cleanCalledContaminated, 0);
  assert.equal(s.meanAbsErrorPts, 23.3); // (5 + 45 + 20) / 3
  assert.equal(s.medianAbsErrorPts, 20);
  assert.equal(s.meanSignedErrorPts, -10); // (-5 - 45 + 20) / 3
  assert.equal(s.confusion.clean.no_answer, 1);
  assert.equal(s.confusion.heavily_contaminated.clean, 1);
  assert.match(formatSummary(s, 'x'), /\| clean \| 1 \| 0 \| 0 \| 1 \|/);
});
