import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, ImageUp, RefreshCw, SwitchCamera } from 'lucide-react';

// Live camera viewfinder for the photo scan (decisions.md D24, D41). The camera needs a secure page
// (https, or localhost on the stage laptop); where it can't start, Upload still opens the phone's
// own camera through the file picker (capture="environment").
const MAX_SIDE = 1568;
const AUTO_KEY = 'chhanni.cameraOn';

function encode(source, width, height) {
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
  return { imageBase64: dataUrl.split(',')[1], mediaType: 'image/jpeg', previewUrl: dataUrl };
}

export async function fileToJpeg(file) {
  const bitmap = await createImageBitmap(file);
  return encode(bitmap, bitmap.width, bitmap.height);
}

function cameraProblem(e) {
  if (!window.isSecureContext) return 'The camera needs a secure (https) page. Use Upload, which opens the phone camera.';
  if (e?.name === 'NotAllowedError') return 'Camera permission was refused. Allow it in the browser, or use Upload.';
  if (e?.name === 'NotFoundError' || e?.name === 'OverconstrainedError') return 'No camera found on this device. Use Upload.';
  return `Camera could not start${e?.message ? ` (${e.message})` : ''}. Use Upload.`;
}

export default function Viewfinder({ still, scanning, disabled, uploadOff, onImage, onRetake, children }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const fileRef = useRef(null);
  const [status, setStatus] = useState('idle'); // idle | starting | live | error
  const [problem, setProblem] = useState(null);
  const [facing, setFacing] = useState('environment');
  const [cams, setCams] = useState(0);

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setStatus((s) => (s === 'live' || s === 'starting' ? 'idle' : s));
  }, []);

  const start = useCallback(async (face = facing) => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus('error');
      setProblem(cameraProblem());
      return;
    }
    setStatus('starting');
    setProblem(null);
    try {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: face }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setStatus('live');
      try { localStorage.setItem(AUTO_KEY, '1'); } catch { /* ignore */ }
      const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
      setCams(devices.filter((d) => d.kind === 'videoinput').length);
    } catch (e) {
      setStatus('error');
      setProblem(cameraProblem(e));
    }
  }, [facing]);

  // Start again on later visits once the presenter has allowed the camera here.
  useEffect(() => {
    let auto = false;
    try { auto = localStorage.getItem(AUTO_KEY) === '1'; } catch { /* ignore */ }
    if (auto && !still && !uploadOff) start();
    return () => streamRef.current?.getTracks().forEach((t) => t.stop());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A still on screen (captured, uploaded or a sample) pauses the camera.
  useEffect(() => { if (still) stop(); }, [still, stop]);

  function capture() {
    const v = videoRef.current;
    if (!v?.videoWidth) {
      setProblem('The camera has no picture yet. Wait a second and press the shutter again, or use Upload.');
      return;
    }
    setProblem(null);
    try {
      onImage(encode(v, v.videoWidth, v.videoHeight), 'camera');
    } catch (e) {
      setProblem(`Could not take the photo (${e.message}). Use Upload.`);
    }
  }

  async function pick(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      onImage(await fileToJpeg(file), 'upload');
    } catch {
      setProblem('Could not read that image file.');
    }
  }

  function flip() {
    const next = facing === 'environment' ? 'user' : 'environment';
    setFacing(next);
    start(next);
  }

  function retake() {
    onRetake();
    if (!uploadOff) start();
  }

  const live = status === 'live' && !still;
  const camOff = disabled || uploadOff;

  return (
    <div className="vf-block">
      <div className={`viewfinder ${scanning ? 'is-scanning' : ''}`}>
        <video ref={videoRef} playsInline muted className={live ? '' : 'hidden'} />
        {still && <img src={still} alt="Lot being scanned" />}
        {!still && !live && (
          <div className="vf-empty">
            {uploadOff ? (
              <>
                <p className="vf-empty-title">Offline mode</p>
                <p className="vf-empty-line">Photo scans need the network here. Try a sample lot.</p>
              </>
            ) : status === 'error' ? (
              <>
                <p className="vf-empty-title">Camera unavailable</p>
                <p className="vf-empty-line">{problem}</p>
              </>
            ) : (
              <>
                <p className="vf-empty-title">Point the camera at a lot</p>
                <p className="vf-empty-line">One photo, the whole pile in frame.</p>
                <button className="primary large" onClick={() => start()} disabled={camOff || status === 'starting'}>
                  <Camera size={18} /> {status === 'starting' ? 'Starting camera…' : 'Start camera'}
                </button>
              </>
            )}
          </div>
        )}
        <span className="corner tl" /><span className="corner tr" /><span className="corner bl" /><span className="corner br" />
        {scanning && <span className="scanline" aria-hidden="true" />}
        {children}
      </div>

      <div className="vf-controls">
        <button onClick={() => fileRef.current?.click()} disabled={camOff || scanning}>
          <ImageUp size={18} /> Upload
        </button>
        <input ref={fileRef} type="file" accept="image/*" capture="environment" onChange={pick} hidden />
        {still ? (
          <button className="shutter-alt" onClick={retake} disabled={scanning}>
            <RefreshCw size={18} /> {uploadOff ? 'Clear' : 'Retake'}
          </button>
        ) : (
          <button className="shutter" onClick={capture} disabled={!live || disabled} aria-label="Take photo and scan">
            <span />
          </button>
        )}
        <button onClick={flip} disabled={!live || cams < 2} aria-label="Switch camera">
          <SwitchCamera size={18} /> Flip
        </button>
      </div>
      {problem && status !== 'error' && <p className="error">{problem}</p>}
    </div>
  );
}
