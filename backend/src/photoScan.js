// Photo scan -> contamination ESTIMATE (decisions.md D24). The estimate feeds the unchanged rule-based
// banding (D15) and pricing (D16); nothing here assigns a band or a value itself.
//
// Method, stated plainly: list the items visible in the lot photo, then
//   contamination % = items NOT in the lot's declared stream / all counted items × 100.
// That is a share by item COUNT, not by weight, and it only sees the top of the pile. It is a demo
// estimate, never polymer-level purity (D2) and never a validated classifier.
//
// Two sources:
// - demo_sample: bundled illustrated sample lots with fixed item lists. No model runs, so the demo
//   works offline and gives the same numbers every time.
// - vision_llm: a general-purpose vision model lists the items in an uploaded photo (D31): Gemini
//   when GEMINI_API_KEY is set (free tier via Google AI Studio), otherwise Claude (ANTHROPIC_API_KEY or
//   `ant auth login`); VISION_PROVIDER=gemini|claude overrides. VISION_PROVIDER=local (D44) sends it
//   instead to an open-weight model running on this machine through Ollama (default
//   qwen3-vl:4b-instruct); only ever chosen explicitly. Any failure (no key, no network, model not
//   running, timeout, rate limit) is a fast 503 that points to the samples, never a hang.
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Anthropic from '@anthropic-ai/sdk';
import { ConflictError, HttpError, ValidationError } from './errors.js';

export const CATEGORIES = Object.freeze(['plastic', 'paper', 'metal', 'glass', 'organic', 'textile', 'other']);
// The streams a lot can be declared as (a subset of the categories above).
export const STREAMS = Object.freeze(['plastic', 'paper', 'metal', 'glass']);

export const METHOD_LABEL =
  'Estimate by item count, not weight: share of visible items outside the declared stream';
export const SOURCE_LABELS = Object.freeze({
  demo_sample: 'Illustrated sample lot with a fixed, pre-counted item list (no model run)',
  vision_llm: 'Item list from a general-purpose vision model (Gemini, Claude or a local open model): not a trained or validated waste classifier',
});
export const PROVIDERS = Object.freeze(['gemini', 'claude', 'local']);
const PROVIDER_NAMES = Object.freeze({ gemini: 'Gemini', claude: 'Claude', local: 'local open model via Ollama' });
const visionLabel = (provider, model, cachedAt) =>
  `Item list from a general-purpose vision model (${PROVIDER_NAMES[provider]}, ${model}): not a trained or validated waste classifier`
  + (cachedAt ? `; saved answer for this exact photo from ${cachedAt.slice(0, 10)}, not re-asked` : '');

// Claude model (D24). Gemini model (D31): a Flash-Lite model, chosen for the free tier's higher
// request limits; override with GEMINI_MODEL.
export const VISION_MODEL = process.env.VISION_MODEL || 'claude-opus-5-5';
export const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
// Local model (D44): an open-weight vision model served by Ollama on this machine. Default
// qwen3-vl:4b-instruct (Apache-2.0, 3.3 GB at Q4, fits a 4 GB laptop GPU with some spill to the CPU);
// qwen3-vl:2b-instruct (1.9 GB) for smaller cards. Read at call time so a test can change them.
export const DEFAULT_LOCAL_MODEL = 'qwen3-vl:4b-instruct';
export const localModel = () => process.env.LOCAL_VISION_MODEL || DEFAULT_LOCAL_MODEL;
export const ollamaHost = () => (process.env.OLLAMA_HOST || 'http://127.0.0.1:11434').replace(/\/+$/, '');
const MEDIA_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

// Bundled samples. Images are illustrations in frontend/public/samples/, not photos of real lots,
// and the item counts are chosen for the demo (one per band, plus a paper lot).
export const DEMO_SAMPLES = Object.freeze([
  {
    id: 'bottle-bale', title: 'Bottle bale', stream: 'plastic', image: '/samples/bottle-bale.svg',
    items: [
      { label: 'plastic bottle', category: 'plastic', count: 28 },
      { label: 'plastic food tub', category: 'plastic', count: 9 },
      { label: 'paper label scrap', category: 'paper', count: 1 },
    ],
  },
  {
    id: 'cardboard', title: 'Cardboard lot', stream: 'paper', image: '/samples/cardboard.svg',
    items: [
      { label: 'flattened carton', category: 'paper', count: 15 },
      { label: 'newspaper bundle', category: 'paper', count: 4 },
      { label: 'plastic wrap', category: 'plastic', count: 1 },
    ],
  },
  {
    id: 'household-dry', title: 'Household dry waste', stream: 'plastic', image: '/samples/household-dry.svg',
    items: [
      { label: 'plastic bottle', category: 'plastic', count: 10 },
      { label: 'plastic pouch', category: 'plastic', count: 7 },
      { label: 'paper cup', category: 'paper', count: 2 },
      { label: 'tin can', category: 'metal', count: 1 },
    ],
  },
  {
    id: 'mixed-bin', title: 'Unsorted bin bag', stream: 'plastic', image: '/samples/mixed-bin.svg',
    items: [
      { label: 'plastic bottle', category: 'plastic', count: 6 },
      { label: 'plastic pouch', category: 'plastic', count: 5 },
      { label: 'food scraps', category: 'organic', count: 5 },
      { label: 'soiled paper', category: 'paper', count: 3 },
      { label: 'cloth rag', category: 'textile', count: 1 },
    ],
  },
]);

function checkStream(stream) {
  if (!STREAMS.includes(stream)) {
    throw new ValidationError(`stream must be one of ${STREAMS.join(', ')} (got ${stream})`);
  }
}

// We never show polymer-level names (D2): a label naming a resin type falls back to its category.
const POLYMER = /\b(PET|PETE|HDPE|LDPE|PVC|PP|PS|EPS|polyethylene|polypropylene|polystyrene|polyvinyl|resin code)\b|(^|\s)#\s?[1-7]\b/i;
export function plainLabel(label, category) {
  const text = String(label ?? '').trim().slice(0, 80);
  return !text || POLYMER.test(text) ? `${category} item` : text;
}

// Pure: item list + declared stream -> contamination estimate, rounded like lots.contamination_pct.
export function estimateContamination(items, stream) {
  checkStream(stream);
  if (!Array.isArray(items)) throw new ValidationError('items must be an array');
  let total = 0;
  let outside = 0;
  const clean = items.map((it) => {
    const count = Number(it?.count);
    if (!CATEGORIES.includes(it?.category) || !Number.isInteger(count) || count < 1 || count > 10000) {
      throw new ValidationError(`invalid item ${JSON.stringify(it)}`);
    }
    total += count;
    if (it.category !== stream) outside += count;
    return { label: plainLabel(it.label, it.category), category: it.category, count, inStream: it.category === stream };
  });
  if (total === 0) throw new ValidationError('no items counted in the photo, so no estimate can be made');
  return {
    contaminationPct: Number(((outside / total) * 100).toFixed(2)),
    itemsCounted: total,
    itemsOutsideStream: outside,
    items: clean,
    method: METHOD_LABEL,
  };
}

async function storeScan(db, { source, stream, estimate, sampleId = null, model = null, imageSha256 = null }) {
  const { rows } = await db.query(
    `INSERT INTO photo_scans (source, declared_stream, contamination_pct, items, sample_id, model, image_sha256)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, created_at`,
    [source, stream, estimate.contaminationPct, JSON.stringify(estimate.items), sampleId, model, imageSha256]
  );
  return {
    scanId: rows[0].id,
    source,
    sourceLabel: SOURCE_LABELS[source],
    stream,
    ...estimate,
    sampleId,
    model,
    createdAt: rows[0].created_at,
  };
}

export async function scanSample(db, { sampleId }) {
  const sample = DEMO_SAMPLES.find((s) => s.id === sampleId);
  if (!sample) throw new ValidationError(`unknown sample ${sampleId}`);
  const estimate = estimateContamination(sample.items, sample.stream);
  return storeScan(db, { source: 'demo_sample', stream: sample.stream, estimate, sampleId });
}

const ITEM_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          label: { type: 'string' },
          category: { type: 'string', enum: [...CATEGORIES] },
          count: { type: 'integer' },
        },
        required: ['label', 'category', 'count'],
        additionalProperties: false,
      },
    },
    not_waste_photo: { type: 'boolean' },
  },
  required: ['items', 'not_waste_photo'],
  additionalProperties: false,
};

// Gemini takes an OpenAPI-style schema (upper-case types, no additionalProperties); we check the
// answer ourselves anyway (estimateContamination rejects anything off-schema).
const GEMINI_SCHEMA = {
  type: 'OBJECT',
  properties: {
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          label: { type: 'STRING' },
          category: { type: 'STRING', enum: [...CATEGORIES] },
          count: { type: 'INTEGER' },
        },
        required: ['label', 'category', 'count'],
      },
    },
    not_waste_photo: { type: 'BOOLEAN' },
  },
  required: ['items', 'not_waste_photo'],
};

const VISION_PROMPT = `This photo shows a lot of collected waste. List the distinct kinds of item you can see and roughly how many of each are visible.
Give each a short label and one category: ${CATEGORIES.join(', ')}. Use "organic" for food or garden waste, and "other" for anything that fits nowhere else (including hazardous items).
Use plain everyday labels (for example "plastic bottle", "food scraps"). Never name a polymer or resin type (no PET, HDPE, PVC, LDPE, PP, PS or resin codes): we only claim material-level categories.
Count only what is visible; don't guess at hidden layers. If the photo doesn't show waste, set not_waste_photo to true and return an empty list.`;

// Local model prompt (D44). Same categories, polymer rule and output shape, but it asks for every
// visible object. On Sidh's laptop the 4B model, given VISION_PROMPT, answered "no items" or "not a
// waste photo" for 25 of 30 tuning photos, treating clean or sorted recyclables as "not waste"
// (three clean amber bottles: "no actual waste items"). Kept separate so Gemini's prompt, which
// PR 17's accuracy test is tuning, does not change.
export const LOCAL_VISION_PROMPT = `List every physical object visible in this photo, grouped by kind, with roughly how many of each.
Count every object, including clean, new or neatly sorted ones: this photo is from a recycling check, so every object counts as an item to sort.
Give each kind a short everyday label and one category: ${CATEGORIES.join(', ')}. Use "organic" for food or garden waste, and "other" for anything that fits nowhere else (including hazardous items).
Never name a polymer or resin type (no PET, HDPE, PVC, LDPE, PP, PS or resin codes): we only claim material-level categories.
Count only what is visible; don't guess at hidden layers. Set not_waste_photo to true only if the photo shows no objects to sort at all (for example only people, a screen or a document); otherwise false.`;
const promptFor = (provider) => (provider === 'local' ? LOCAL_VISION_PROMPT : VISION_PROMPT);

export class VisionUnavailableError extends HttpError {
  constructor(message) {
    super(503, message);
  }
}


// Stage hardening (D30). The SDK defaults (10-minute timeout, 2 retries) could leave an upload
// spinning for half an hour on a dead venue network, so fail fast and point to the samples.
// PHOTO_UPLOAD=off turns uploads off entirely (offline stage mode); the samples never need the network.
// Both read the environment at call time, so a test (or a restart with a new .env) can change them.
// A local model gets 60 s by default instead of 20 s (D44): the first call after Ollama starts loads
// the model into memory, and on a 4 GB card part of it runs on the CPU. VISION_TIMEOUT_MS wins if set.
export const visionTimeoutMs = (provider = visionProvider()) =>
  Number(process.env.VISION_TIMEOUT_MS) || (provider === 'local' ? 60000 : 20000);
export const VISION_TIMEOUT_MS = visionTimeoutMs('gemini');
export const photoUploadEnabled = () => !/^(off|0|false|no)$/i.test(process.env.PHOTO_UPLOAD ?? '');
export const visionClientOptions = () => ({ timeout: visionTimeoutMs('claude'), maxRetries: 0 });

// Which vision model an upload goes to (D31): VISION_PROVIDER if set, else Gemini when a Gemini key
// is present, else Claude. The local model (D44) is never picked automatically: VISION_PROVIDER=local
// (or "ollama").
export function visionProvider() {
  const forced = (process.env.VISION_PROVIDER ?? '').trim().toLowerCase();
  if (forced === 'ollama') return 'local';
  if (PROVIDERS.includes(forced)) return forced;
  return process.env.GEMINI_API_KEY ? 'gemini' : 'claude';
}
// Whether the chosen provider has what it needs in the environment. The local model needs no key
// (whether Ollama is actually running is only known when an upload tries it).
export function visionKeySet(provider = visionProvider()) {
  if (provider === 'local') return true;
  return Boolean(provider === 'gemini' ? process.env.GEMINI_API_KEY : process.env.ANTHROPIC_API_KEY);
}
export function visionModel(provider = visionProvider()) {
  if (provider === 'local') return localModel();
  return provider === 'gemini' ? GEMINI_MODEL : VISION_MODEL;
}

const useSample = 'Use a sample lot instead.';
const seconds = (ms) => Math.max(1, Math.round(ms / 1000));

let client;
function visionClient() {
  client ??= new Anthropic(visionClientOptions());
  return client;
}

// For tests: swap the Anthropic client for a stub.
export function setVisionClient(stub) {
  client = stub;
}

// ---- Gemini (D31) ----
// Plain fetch to the REST generateContent endpoint: no extra dependency, and the abort signal bounds
// the whole request (connect, headers and body) by the same timeout. No retries.
let geminiFetch;
export function setGeminiFetch(stub) {
  geminiFetch = stub;
}

// After a 429 (free-tier quota) we stop calling Gemini for a while, so every further upload is an
// instant 503 instead of another wasted request. Uses Google's RetryInfo delay when given, capped.
const RATE_LIMIT_COOLDOWN_MS = 60_000;
const RATE_LIMIT_COOLDOWN_MAX_MS = 5 * 60_000;
let rateLimitedUntil = 0;
export function resetVisionState() {
  rateLimitedUntil = 0;
}

function retryDelayMs(errorBody) {
  const info = errorBody?.error?.details?.find((d) => String(d?.['@type'] ?? '').endsWith('google.rpc.RetryInfo'));
  const secs = Number.parseFloat(String(info?.retryDelay ?? ''));
  return Number.isFinite(secs) && secs > 0 ? Math.min(secs * 1000, RATE_LIMIT_COOLDOWN_MAX_MS) : RATE_LIMIT_COOLDOWN_MS;
}

const geminiKeyError = () => new VisionUnavailableError(
  `Photo scanning with Gemini needs a valid GEMINI_API_KEY (free from Google AI Studio). ${useSample}`);

async function askGemini({ imageBase64, mediaType }) {
  if (!process.env.GEMINI_API_KEY) throw geminiKeyError();
  if (Date.now() < rateLimitedUntil) {
    throw new VisionUnavailableError(
      `Gemini rate limit reached; uploads paused for about ${seconds(rateLimitedUntil - Date.now())} s. ${useSample}`);
  }
  const baseUrl = (process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com').replace(/\/+$/, '');
  const timeout = visionTimeoutMs('gemini');
  let res;
  let body;
  try {
    res = await (geminiFetch ?? fetch)(`${baseUrl}/v1beta/models/${encodeURIComponent(GEMINI_MODEL)}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
      body: JSON.stringify({
        contents: [{
          role: 'user',
          parts: [{ inlineData: { mimeType: mediaType, data: imageBase64 } }, { text: VISION_PROMPT }],
        }],
        generationConfig: { responseMimeType: 'application/json', responseSchema: GEMINI_SCHEMA },
      }),
      signal: AbortSignal.timeout(timeout),
    });
    body = await res.json().catch(() => null);
  } catch (err) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      throw new VisionUnavailableError(`Vision model did not answer within ${seconds(timeout)} s (network slow or offline). ${useSample}`);
    }
    throw new VisionUnavailableError(`Could not reach the vision model (no network?). ${useSample}`);
  }
  if (res.status === 429) {
    rateLimitedUntil = Date.now() + retryDelayMs(body);
    throw new VisionUnavailableError(`Gemini rate limit reached (free-tier quota). ${useSample}`);
  }
  const keyProblem = res.status === 401 || res.status === 403
    || (res.status === 400 && /API_KEY_INVALID|API key/i.test(JSON.stringify(body?.error ?? '')));
  if (keyProblem) throw geminiKeyError();
  if (!res.ok) throw new VisionUnavailableError(`Vision model request failed (${res.status}). ${useSample}`);

  const candidate = body?.candidates?.[0];
  const text = (candidate?.content?.parts ?? []).filter((p) => !p.thought && typeof p.text === 'string').map((p) => p.text).join('');
  if (body?.promptFeedback?.blockReason || !text) {
    throw new VisionUnavailableError(`The vision model declined this photo. ${useSample}`);
  }
  return { text, model: GEMINI_MODEL };
}

// ---- Claude (D24) ----
async function askClaude({ imageBase64, mediaType }) {
  let response;
  try {
    response = await visionClient().beta.messages.create({
      model: VISION_MODEL,
      max_tokens: 4000,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: ITEM_SCHEMA } },
      // Server-side fallback if the model declines; routes by refusal category.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: mediaType, data: imageBase64 } },
          { type: 'text', text: VISION_PROMPT },
        ],
      }],
    });
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError || /credential|api key|apiKey|authToken/i.test(err?.message ?? '')) {
      throw new VisionUnavailableError(
        `Photo scanning needs a GEMINI_API_KEY or Anthropic credentials (ANTHROPIC_API_KEY, or \`ant auth login\`). ${useSample}`);
    }
    if (err instanceof Anthropic.APIConnectionTimeoutError) {
      throw new VisionUnavailableError(
        `Vision model did not answer within ${seconds(visionTimeoutMs('claude'))} s (network slow or offline). ${useSample}`);
    }
    if (err instanceof Anthropic.APIConnectionError) {
      throw new VisionUnavailableError(`Could not reach the vision model (no network?). ${useSample}`);
    }
    if (err instanceof Anthropic.APIError) {
      throw new VisionUnavailableError(`Vision model request failed (${err.status ?? 'network'}). ${useSample}`);
    }
    throw err;
  }
  if (response.stop_reason === 'refusal') {
    throw new VisionUnavailableError(`The vision model declined this photo. ${useSample}`);
  }
  return { text: response.content.find((b) => b.type === 'text')?.text, model: response.model ?? VISION_MODEL };
}

// ---- Local open model through Ollama (D44) ----
// POST /api/chat on the Ollama server (default http://127.0.0.1:11434), image as base64, its own
// prompt (LOCAL_VISION_PROMPT, same rules and categories), and the same JSON schema as Claude's as Ollama's `format`, so the answer has the same shape.
// The photo never leaves this machine unless OLLAMA_HOST points elsewhere.
// Options: temperature 0 so the same photo gives the same list as far as the runtime allows. Small
// models at temperature 0 can loop, listing "1 plastic bottle" over and over until the time runs out
// (seen with qwen3-vl 2B on a test photo, D44), so a mild repeat penalty breaks the loop and
// num_predict caps the answer: a real item list is a few hundred tokens.
const LOCAL_OPTIONS = Object.freeze({ temperature: 0, repeat_penalty: 1.15, num_predict: 1024 });
const localHint = 'Is Ollama running (`ollama serve`, or the Ollama app)?';
async function askLocal({ imageBase64 }) {
  const model = localModel();
  const timeout = visionTimeoutMs('local');
  let res;
  let body;
  try {
    res = await fetch(`${ollamaHost()}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: LOCAL_VISION_PROMPT, images: [imageBase64] }],
        format: ITEM_SCHEMA,
        stream: false,
        keep_alive: process.env.LOCAL_VISION_KEEP_ALIVE || '30m',
        options: LOCAL_OPTIONS,
      }),
      signal: AbortSignal.timeout(timeout),
    });
    body = await res.json().catch(() => null);
  } catch (err) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      throw new VisionUnavailableError(
        `The local vision model (${model}) did not answer within ${seconds(timeout)} s. The first photo after Ollama starts also loads the model; try once more. ${useSample}`);
    }
    throw new VisionUnavailableError(`Could not reach the local vision model at ${ollamaHost()}. ${localHint} ${useSample}`);
  }
  const message = String(body?.error ?? '');
  if (res.status === 404 || /model .*not found/i.test(message)) {
    throw new VisionUnavailableError(`The local model ${model} is not downloaded yet: run \`ollama pull ${model}\`. ${useSample}`);
  }
  if (!res.ok) {
    // Ollama's own error text (for example out of memory) is local and short; pass the start of it on.
    const detail = message ? `: ${message.slice(0, 160)}` : '';
    throw new VisionUnavailableError(`Local vision model request failed (${res.status}${detail}). ${useSample}`);
  }
  if (body?.done_reason === 'length') {
    throw new VisionUnavailableError(`The local vision model's answer ran too long and was cut off. ${useSample}`);
  }
  const text = body?.message?.content;
  if (typeof text !== 'string' || !text.trim()) {
    throw new VisionUnavailableError(`The local vision model gave no answer for this photo. ${useSample}`);
  }
  return { text, model: body?.model || model };
}

// ---- Saved answers (D31) ----
// The item list a model gave for an exact image (by SHA-256 and model) is kept on disk, so the same
// photo uploaded again is scored with no network and no quota. Survives demo resets. A fresh photo
// always goes to the model. VISION_CACHE_DIR=off turns this off.
const DEFAULT_CACHE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.vision-cache');
// The prompt is part of the key, so answers saved under an older prompt are never reused.
const promptVersion = (provider) => createHash('sha256').update(promptFor(provider)).digest('hex').slice(0, 8);
function cachePath(model, imageSha256, provider) {
  const dir = process.env.VISION_CACHE_DIR || DEFAULT_CACHE_DIR;
  if (/^(off|0|false|no)$/i.test(dir)) return null;
  return path.join(dir, `${model.replace(/[^A-Za-z0-9._-]/g, '_')}-${promptVersion(provider)}-${imageSha256}.json`);
}
async function readCached(file) {
  if (!file) return null;
  try {
    const saved = JSON.parse(await readFile(file, 'utf8'));
    return Array.isArray(saved.items) ? saved : null;
  } catch {
    return null;
  }
}
async function writeCached(file, record) {
  if (!file) return;
  try {
    await mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(record));
    await rename(tmp, file);
  } catch {
    // A cache we can't write is not worth failing a scan over.
  }
}

export async function scanPhoto(db, { imageBase64, mediaType, stream }) {
  if (!photoUploadEnabled()) {
    throw new VisionUnavailableError(`Photo upload is off on this machine (offline mode, PHOTO_UPLOAD=off). ${useSample}`);
  }
  checkStream(stream);
  if (!MEDIA_TYPES.includes(mediaType)) {
    throw new ValidationError(`mediaType must be one of ${MEDIA_TYPES.join(', ')}`);
  }
  if (typeof imageBase64 !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(imageBase64)) {
    throw new ValidationError('imageBase64 must be a base64 string without a data: prefix');
  }
  const bytes = Buffer.from(imageBase64, 'base64');
  if (bytes.length === 0 || bytes.length > MAX_IMAGE_BYTES) {
    throw new ValidationError(`image must be between 1 byte and ${MAX_IMAGE_BYTES / 1024 / 1024} MB`);
  }
  const imageSha256 = createHash('sha256').update(bytes).digest('hex');
  // One photo backs at most one lot (D32): refuse before spending a model call. The unique index
  // in migration 010 is what actually enforces it, including for two scans racing to one lot.
  const used = await db.query('SELECT lot_code FROM lots WHERE photo_image_sha256 = $1', [imageSha256]);
  if (used.rowCount > 0) {
    throw new ConflictError(`This exact photo already backs lot ${used.rows[0].lot_code}; one photo can back only one lot.`);
  }
  const provider = visionProvider();
  const file = cachePath(visionModel(provider), imageSha256, provider);

  const saved = await readCached(file);
  if (saved) {
    const estimate = estimateContamination(saved.items, stream);
    const scan = await storeScan(db, { source: 'vision_llm', stream, estimate, model: saved.model, imageSha256 });
    return { ...scan, provider, cached: true, sourceLabel: visionLabel(provider, saved.model, saved.savedAt) };
  }

  const ask = { gemini: askGemini, claude: askClaude, local: askLocal }[provider];
  const { text, model } = await ask({ imageBase64, mediaType });
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new VisionUnavailableError('The vision model returned an unreadable answer. Try again or use a sample lot.');
  }
  if (parsed?.not_waste_photo) throw new ValidationError('That photo does not look like a waste lot.');
  if (!Array.isArray(parsed?.items)) {
    throw new VisionUnavailableError('The vision model returned an unreadable answer. Try again or use a sample lot.');
  }
  const items = parsed.items.filter((it) => Number.isInteger(it?.count) && it.count > 0);
  const estimate = estimateContamination(items, stream);
  await writeCached(file, { provider, model, items, savedAt: new Date().toISOString() });
  const scan = await storeScan(db, { source: 'vision_llm', stream, estimate, model, imageSha256 });
  return { ...scan, provider, cached: false, sourceLabel: visionLabel(provider, model) };
}
