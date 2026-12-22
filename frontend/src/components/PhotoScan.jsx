import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { fmtNum } from '../format.js';

// Photo scan (decisions.md D24): a sample lot or an uploaded photo -> a contamination estimate by item
// count, which then drives the same placeholder bands and pricing as the slider.
const MAX_SIDE = 1568;

// Downscale in the browser so uploads stay small and fast; always re-encode as JPEG.
async function toJpegBase64(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
  return { imageBase64: dataUrl.split(',')[1], mediaType: 'image/jpeg', previewUrl: dataUrl };
}

// Which vision model reads an upload (D31). Without GEMINI_API_KEY the backend falls back to Claude,
// which also needs its own sign-in, so say that instead of naming a model that may not answer.
function UploadHint({ upload }) {
  // Local open model through Ollama (D44): no key, no network; the photo stays on this machine.
  if (upload.provider === 'local') {
    return (
      <p className="fine">
        Uploads are read by a local open model on this machine ({upload.model}, via Ollama), with no network. If Ollama is not
        running you get a message at once; a slow answer gives up after {upload.timeoutSeconds} s
      </p>
    );
  }
  const name = upload.provider === 'gemini' ? 'Gemini' : 'Claude';
  if (upload.provider === 'gemini' || upload.keySet) {
    return <p className="fine">Uploads are read by {name} ({upload.model}). If it is slow or unreachable you get a message within {upload.timeoutSeconds} s</p>;
  }
  return (
    <p className="fine">
      No GEMINI_API_KEY on this machine, so uploads go to Claude ({upload.model}) and need its sign-in. Without one you get a
      message within {upload.timeoutSeconds} s. The samples always work
    </p>
  );
}

export default function PhotoScan({ meta, disabled, onResult, log }) {
  const [samples, setSamples] = useState([]);
  const [stream, setStream] = useState('plastic');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    api.scanSamples().then((r) => setSamples(r.samples)).catch((e) => setError(e.message));
  }, []);

  async function run(fn, previewUrl) {
    setBusy(true);
    setError(null);
    try {
      const r = await fn();
      setResult(r);
      setPreview(previewUrl);
      onResult(r);
      const via = r.source === 'demo_sample' ? 'illustrated sample'
        : `vision model ${r.model}${r.cached ? ', saved answer for this photo' : ''}`;
      log(`Photo scan #${r.scanId} (${via}): `
        + `${r.itemsOutsideStream} of ${r.itemsCounted} visible items outside the ${r.stream} stream → ${fmtNum(r.contaminationPct, 1)}% contamination estimate.`);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const scanSample = (s) => run(() => api.scanSample(s.id), s.image);

  async function upload(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    let img;
    try {
      img = await toJpegBase64(file);
    } catch {
      setError('Could not read that image file.');
      return;
    }
    run(() => api.scanPhoto({ imageBase64: img.imageBase64, mediaType: img.mediaType, stream }), img.previewUrl);
  }

  const streams = meta?.placeholders.photoScan?.streams ?? ['plastic'];
  // Offline stage mode (PHOTO_UPLOAD=off): samples still work, uploads are switched off up front.
  const uploadOff = meta?.photoUpload?.enabled === false;
  const uploadBlocked = disabled || busy || uploadOff;

  return (
    <div className="photo-scan">
      <div className="photo-scan-head">
        <strong>Scan by photo</strong>
        <span className="fine">or set the estimate by hand with the slider below</span>
      </div>
      <div className="sample-row" role="group" aria-label="Sample lots">
        {samples.map((s) => (
          <button key={s.id} className="sample" onClick={() => scanSample(s)} disabled={disabled || busy} title={`${s.title} (${s.stream} stream)`}>
            <img src={s.image} alt="" />
            <span>{s.title}</span>
          </button>
        ))}
      </div>
      <div className="upload-row">
        <label>
          Declared stream
          <select value={stream} onChange={(e) => setStream(e.target.value)} disabled={busy}>
            {streams.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label className={`button ${uploadBlocked ? 'disabled' : ''}`}>
          {busy ? 'Scanning…' : uploadOff ? 'Photo upload off' : 'Upload or take a photo'}
          <input type="file" accept="image/*" capture="environment" onChange={upload} disabled={uploadBlocked} hidden />
        </label>
      </div>
      {uploadOff && <p className="fine">Offline mode: uploads need the network, so use a sample lot.</p>}
      {!uploadOff && meta?.photoUpload?.provider && <UploadHint upload={meta.photoUpload} />}
      {error && <p className="error" role="alert">{error}</p>}
      {result && (
        <div className="scan-result" aria-live="polite">
          {preview && <img className="scan-preview" src={preview} alt="Scanned lot" />}
          <div>
            <div>
              <strong>{fmtNum(result.contaminationPct, 1)}%</strong> estimated contamination ·{' '}
              {result.itemsOutsideStream} of {result.itemsCounted} items outside the <em>{result.stream}</em> stream
            </div>
            <ul className="items">
              {result.items.map((it, i) => (
                <li key={i} className={it.inStream ? 'in' : 'out'}>
                  {it.inStream ? '✓' : '✗'} {it.count} × {it.label} <span className="fine">({it.category})</span>
                </li>
              ))}
            </ul>
            <p className="fine">{result.sourceLabel}. {result.method}.</p>
          </div>
        </div>
      )}
    </div>
  );
}
