// Resets the DEMO database to the clean seed-2026 SYNTHETIC dataset without the API running
// (decisions.md D30): the same code as the dashboard's Reset demo button.
//   npm run demo:reset              fast path (about 1 s), falls back to a full reseed if needed
//   npm run demo:reset -- --full    always regenerate and reseed (about 15 s)
import { pool } from '../src/db.js';
import { resetDemo } from '../src/demoReset.js';

try {
  const r = await resetDemo(pool, { full: process.argv.includes('--full') });
  console.log(r.dataNotice);
  console.log(`${r.mode} reset in ${r.seconds.toFixed(1)} s${r.fallbackReason ? ` (full because: ${r.fallbackReason})` : ''}: `
    + `${r.wards} wards, ${r.logs} trip entries in the audit window, ${r.historyLogs} in past windows (seed ${r.seed}).`);
} catch (err) {
  console.error(`reset failed: ${err.message}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
