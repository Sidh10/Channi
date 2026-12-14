#!/usr/bin/env node
// Change-ledger check (docs/decisions.md D25). Every file changed on this branch since it left the
// base branch must be named, in backticks, in docs/change-ledger.md.
//   node .claude/hooks/ledger-check.mjs              report; exit 1 if any file is missing
//   node .claude/hooks/ledger-check.mjs --base REF   compare with REF instead of origin/main
//   node .claude/hooks/ledger-check.mjs --stop-hook  Claude Code Stop hook: reads hook JSON on stdin,
//                                                    blocks the stop once with the missing files
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';

const LEDGER = 'docs/change-ledger.md';
const EXEMPT = [LEDGER, /^docs\/reports\//];

const args = process.argv.slice(2);
const stopHook = args.includes('--stop-hook');
const baseIdx = args.indexOf('--base');
const base = baseIdx >= 0 ? args[baseIdx + 1] : 'origin/main';

const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).trim();
const root = git('rev-parse', '--show-toplevel');
process.chdir(root);

let hookInput = {};
if (stopHook) {
  try { hookInput = JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch { hookInput = {}; }
}

let mergeBase;
try { mergeBase = git('merge-base', 'HEAD', base); } catch {
  console.error(`ledger-check: cannot find merge base with ${base}; skipping.`);
  process.exit(0);
}
const lines = (s) => s.split('\n').map((x) => x.trim()).filter(Boolean);
const changed = new Set([
  ...lines(git('diff', '--name-only', mergeBase, 'HEAD')),
  ...(stopHook || !args.includes('--committed-only') ? [
    ...lines(git('diff', '--name-only', 'HEAD')),
    ...lines(git('ls-files', '--others', '--exclude-standard')),
  ] : []),
]);

const ledger = existsSync(LEDGER) ? readFileSync(LEDGER, 'utf8') : '';
const missing = [...changed]
  .filter((f) => !EXEMPT.some((e) => (typeof e === 'string' ? e === f : e.test(f))))
  .filter((f) => !ledger.includes('`' + f + '`'))
  .sort();

if (stopHook) {
  if (missing.length && !hookInput.stop_hook_active) {
    process.stdout.write(JSON.stringify({
      decision: 'block',
      reason: `Change ledger: ${missing.length} changed file(s) have no row in ${LEDGER}. ` +
        `Add a row (what, why with task + decision ID, tests and result) naming each in backticks: ` +
        missing.join(', '),
    }));
  } else if (missing.length) {
    console.error(`ledger-check: still missing ledger rows for ${missing.join(', ')}`);
  }
  process.exit(0);
}

if (missing.length) {
  console.error(`Change ledger: ${missing.length} file(s) changed since ${base} with no row in ${LEDGER}:`);
  for (const f of missing) console.error(`  - ${f}`);
  console.error('Name each file in backticks in a ledger row (see the format at the top of the ledger).');
  process.exit(1);
}
console.log(`Change ledger: all ${changed.size} changed file(s) since ${base} are covered.`);
