// Photo-scan accuracy check on web photos, labelled by eye (decisions.md D43). A small test, not a validation.
//
// Runs the REAL upload path (scanPhoto in src/photoScan.js: same prompt, same model, same saved-answer
// cache, same item-count estimate) on every photo in data/photo-scan-eval/labels.csv, with a stub in
// place of Postgres, and compares the result with labels written by eye BEFORE any scan was run.
//
//   node --env-file-if-exists=../.env scripts/photo-scan-eval.js --set tuning [--tag round0]
//   node --env-file-if-exists=../.env scripts/photo-scan-eval.js --set heldout --tag final
//   node scripts/photo-scan-eval.js --set tuning --summary-only     (no model calls, labels only)
//
// Needs GEMINI_API_KEY (or a network secret on generativelanguage.googleapis.com plus a dummy key).
// Free tier: about 15 requests a minute for Flash-Lite, so uncached calls are spaced 4.5 s apart and
// the run stops at the first rate-limit answer rather than burning the day's quota.
//
// The labels are one person's by-eye item counts of the VISIBLE items, not weighed lots. They test
// whether the model counts and sorts what a person sees; they say nothing about weight-based purity.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { classifyContamination } from '../src/banding.js';
import { scanPhoto, visionModel, visionProvider } from '../src/photoScan.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const EVAL_DIR = path.resolve(here, '../../data/photo-scan-eval');
const BANDS = ['clean', 'mixed', 'heavily_contaminated'];
const SPACING_MS = Number(process.env.EVAL_SPACING_MS ?? 4500);

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
}
const SET = arg('set', 'tuning');
const TAG = arg('tag', 'run');
const SUMMARY_ONLY = process.argv.includes('--summary-only');
const ONLY = arg('only', null);

// Minimal CSV reader for our own file (quoted fields may contain commas; no embedded newlines).
export function parseCsv(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('#'));
  const split = (line) => {
    const out = [];
    let cur = '';
    let q = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (q) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i += 1; } else if (ch === '"') q = false; else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === ',') { out.push(cur); cur = ''; } else cur += ch;
    }
    out.push(cur);
    return out;
  };
  const head = split(lines[0]);
  return lines.slice(1).map((l) => Object.fromEntries(split(l).map((v, i) => [head[i], v])));
}

// Stand-in for Postgres: no lot uses the photo yet, and a stored scan just gets an id.
function stubDb() {
  let id = 0;
  return {
    async query(sql) {
      if (/SELECT lot_code FROM lots/.test(sql)) return { rowCount: 0, rows: [] };
      id += 1;
      return { rowCount: 1, rows: [{ id, created_at: new Date().toISOString() }] };
    },
  };
}

const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const mediaTypeOf = (file) => (/\.png$/i.test(file) ? 'image/png' : 'image/jpeg');

export function summarise(results) {
  const matrix = Object.fromEntries(BANDS.map((t) => [t, Object.fromEntries([...BANDS, 'no_answer'].map((p) => [p, 0]))]));
  let scored = 0;
  let exact = 0;
  let cleanTp = 0; let cleanFp = 0; let cleanFn = 0;
  const absErr = [];
  const signedErr = [];
  for (const r of results) {
    const pred = r.predBand ?? 'no_answer';
    matrix[r.truthBand][pred] += 1;
    if (!r.predBand) continue;
    scored += 1;
    if (pred === r.truthBand) exact += 1;
    if (pred === 'clean' && r.truthBand === 'clean') cleanTp += 1;
    if (pred === 'clean' && r.truthBand !== 'clean') cleanFp += 1;
    if (pred !== 'clean' && r.truthBand === 'clean') cleanFn += 1;
    absErr.push(Math.abs(r.predPct - r.truthPct));
    signedErr.push(r.predPct - r.truthPct);
  }
  const mean = (a) => (a.length ? Number((a.reduce((s, x) => s + x, 0) / a.length).toFixed(1)) : null);
  const median = (a) => {
    if (!a.length) return null;
    const s = [...a].sort((x, y) => x - y);
    const m = Math.floor(s.length / 2);
    return Number((s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2).toFixed(1));
  };
  return {
    photos: results.length,
    scored,
    noAnswer: results.length - scored,
    bandExact: exact,
    // "Wrongly paid as clean": the costly error for a credit, a contaminated lot priced as clean.
    contaminatedCalledClean: cleanFp,
    cleanCalledContaminated: cleanFn,
    cleanCorrect: cleanTp,
    meanAbsErrorPts: mean(absErr),
    medianAbsErrorPts: median(absErr),
    meanSignedErrorPts: mean(signedErr),
    confusion: matrix,
  };
}

export function formatSummary(s, title) {
  const rows = BANDS.map((t) => `| ${t} | ${[...BANDS, 'no_answer'].map((p) => s.confusion[t][p]).join(' | ')} |`);
  return [
    `### ${title}`,
    '',
    `${s.photos} photos; ${s.scored} scored, ${s.noAnswer} with no usable answer.`,
    `Band right: ${s.bandExact} of ${s.scored}. Contaminated lot called clean: ${s.contaminatedCalledClean}. Clean lot called contaminated: ${s.cleanCalledContaminated}.`,
    `Contamination estimate vs by-eye label: mean absolute error ${s.meanAbsErrorPts} points, median ${s.medianAbsErrorPts}, mean signed error ${s.meanSignedErrorPts} (positive = model says dirtier).`,
    '',
    '| truth \\ scan | clean | mixed | heavily_contaminated | no answer |',
    '|---|---|---|---|---|',
    ...rows,
  ].join('\n');
}

async function main() {
  const labels = parseCsv(await readFile(path.join(EVAL_DIR, 'labels.csv'), 'utf8'))
    .filter((r) => r.set === SET && (!ONLY || r.id === ONLY));
  if (!labels.length) throw new Error(`no labelled photos in set "${SET}"`);
  const provider = visionProvider();
  console.log(`${labels.length} photos in set ${SET}; provider ${provider}, model ${visionModel(provider)}`);

  const db = stubDb();
  const results = [];
  let lastCall = 0;
  for (const row of labels) {
    const truthPct = Number(row.truth_contamination_pct);
    const truth = { id: row.id, file: row.file, stream: row.stream, scene: row.scene, truthPct, truthBand: classifyContamination(truthPct).band };
    if (SUMMARY_ONLY) { results.push({ ...truth, predPct: null, predBand: null }); continue; }
    const bytes = await readFile(path.join(EVAL_DIR, 'images', row.file));
    const wait = lastCall + SPACING_MS - Date.now();
    if (wait > 0) await sleep(wait);
    try {
      const scan = await scanPhoto(db, { imageBase64: bytes.toString('base64'), mediaType: mediaTypeOf(row.file), stream: row.stream });
      if (!scan.cached) lastCall = Date.now();
      const predBand = classifyContamination(scan.contaminationPct).band;
      results.push({
        ...truth, predPct: scan.contaminationPct, predBand, cached: scan.cached, model: scan.model,
        itemsCounted: scan.itemsCounted, itemsOutsideStream: scan.itemsOutsideStream,
        items: scan.items.map((it) => `${it.count} ${it.label} [${it.category}]`),
      });
      console.log(`${row.id} truth ${truthPct}% ${truth.truthBand} | scan ${scan.contaminationPct}% ${predBand}${scan.cached ? ' (saved)' : ''}`);
    } catch (err) {
      lastCall = Date.now();
      results.push({ ...truth, predPct: null, predBand: null, error: `${err.status ?? ''} ${err.message}`.trim() });
      console.log(`${row.id} ERROR ${err.status ?? ''} ${err.message}`);
      if (/rate limit/i.test(err.message)) { console.log('Rate limited: stopping this run.'); break; }
      if (/needs a valid GEMINI_API_KEY|needs a GEMINI_API_KEY/i.test(err.message)) { console.log('No usable key: stopping.'); break; }
    }
  }
  const summary = summarise(results);
  // How busy the photo is (labelled before scanning): single_items, sorted_lot, dense_pile.
  const byScene = Object.fromEntries([...new Set(results.map((r) => r.scene))].sort()
    .map((sc) => [sc, summarise(results.filter((r) => r.scene === sc))]));
  const text = [formatSummary(summary, `${SET} set, ${TAG}`),
    ...Object.entries(byScene).map(([sc, s]) => formatSummary(s, `${SET} set, ${TAG}: ${sc} photos only`))].join('\n\n');
  console.log(`\n${text}`);
  if (!SUMMARY_ONLY) {
    const outDir = path.join(EVAL_DIR, 'results');
    await mkdir(outDir, { recursive: true });
    const out = { set: SET, tag: TAG, provider, model: visionModel(provider), ranAt: new Date().toISOString(), summary, byScene, results };
    await writeFile(path.join(outDir, `${TAG}-${SET}.json`), `${JSON.stringify(out, null, 1)}\n`);
    console.log(`\nwrote results/${TAG}-${SET}.json`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => { console.error(err); process.exit(1); });
}
