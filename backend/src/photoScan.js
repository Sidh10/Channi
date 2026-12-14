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
// - vision_llm: a general-purpose vision model (Claude) lists the items in an uploaded photo. Needs
//   Anthropic credentials (ANTHROPIC_API_KEY, or `ant auth login`); without them the endpoint says so.
import { createHash } from 'node:crypto';
import Anthropic from '@anthropic-ai/sdk';
import { HttpError, ValidationError } from './errors.js';

export const CATEGORIES = Object.freeze(['plastic', 'paper', 'metal', 'glass', 'organic', 'textile', 'other']);
// The streams a lot can be declared as (a subset of the categories above).
export const STREAMS = Object.freeze(['plastic', 'paper', 'metal', 'glass']);

export const METHOD_LABEL =
  'Estimate by item count, not weight: share of visible items outside the declared stream';
export const SOURCE_LABELS = Object.freeze({
  demo_sample: 'Illustrated sample lot with a fixed, pre-counted item list (no model run)',
  vision_llm: 'Item list from a general-purpose vision model (Claude): not a trained or validated waste classifier',
});

export const VISION_MODEL = process.env.VISION_MODEL || 'claude-opus-5-5';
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

const VISION_PROMPT = `This photo shows a lot of collected waste. List the distinct kinds of item you can see and roughly how many of each are visible.
Give each a short label and one category: ${CATEGORIES.join(', ')}. Use "organic" for food or garden waste, and "other" for anything that fits nowhere else (including hazardous items).
Use plain everyday labels (for example "plastic bottle", "food scraps"). Never name a polymer or resin type (no PET, HDPE, PVC, LDPE, PP, PS or resin codes): we only claim material-level categories.
Count only what is visible; don't guess at hidden layers. If the photo doesn't show waste, set not_waste_photo to true and return an empty list.`;

export class VisionUnavailableError extends HttpError {
  constructor(message) {
    super(503, message);
  }
}

// Stage hardening (D30). The SDK defaults (10-minute timeout, 2 retries) could leave an upload
// spinning for half an hour on a dead venue network, so fail fast and point to the samples.
// PHOTO_UPLOAD=off turns uploads off entirely (offline stage mode); the samples never need the network.
export const VISION_TIMEOUT_MS = Number(process.env.VISION_TIMEOUT_MS) || 20000;
export const photoUploadEnabled = () => !/^(off|0|false|no)$/i.test(process.env.PHOTO_UPLOAD ?? '');
export const visionClientOptions = () => ({ timeout: VISION_TIMEOUT_MS, maxRetries: 0 });

let client;
function visionClient() {
  client ??= new Anthropic(visionClientOptions());
  return client;
}

// For tests: swap the Anthropic client for a stub.
export function setVisionClient(stub) {
  client = stub;
}

export async function scanPhoto(db, { imageBase64, mediaType, stream }) {
  if (!photoUploadEnabled()) {
    throw new VisionUnavailableError('Photo upload is off on this machine (offline mode, PHOTO_UPLOAD=off). Use a sample lot instead.');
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
        'Photo scanning needs Anthropic credentials (set ANTHROPIC_API_KEY, or run `ant auth login`). Use a sample lot instead.');
    }
    if (err instanceof Anthropic.APIConnectionTimeoutError) {
      throw new VisionUnavailableError(
        `Vision model did not answer within ${Math.round(VISION_TIMEOUT_MS / 1000)} s (network slow or offline). Use a sample lot instead.`);
    }
    if (err instanceof Anthropic.APIConnectionError) {
      throw new VisionUnavailableError('Could not reach the vision model (no network?). Use a sample lot instead.');
    }
    if (err instanceof Anthropic.APIError) {
      throw new VisionUnavailableError(`Vision model request failed (${err.status ?? 'network'}). Use a sample lot instead.`);
    }
    throw err;
  }
  if (response.stop_reason === 'refusal') {
    throw new VisionUnavailableError('The vision model declined this photo. Use a sample lot instead.');
  }
  const text = response.content.find((b) => b.type === 'text')?.text;
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new VisionUnavailableError('The vision model returned an unreadable answer. Try again or use a sample lot.');
  }
  if (parsed.not_waste_photo) throw new ValidationError('That photo does not look like a waste lot.');
  const items = parsed.items.filter((it) => Number.isInteger(it.count) && it.count > 0);
  const estimate = estimateContamination(items, stream);
  return storeScan(db, { source: 'vision_llm', stream, estimate, model: response.model ?? VISION_MODEL, imageSha256 });
}
