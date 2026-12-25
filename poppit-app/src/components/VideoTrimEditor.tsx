import { useEffect, useRef, useState } from 'react';
import { Scissors, Volume2 } from 'lucide-react';

type FFmpegInstance = {
  load: (config: { coreURL: string; wasmURL: string; classWorkerURL?: string }) => Promise<void>;
  writeFile: (name: string, data: Uint8Array) => Promise<void>;
  exec: (args: string[]) => Promise<number>;
  readFile: (name: string) => Promise<Uint8Array | string>;
  deleteFile: (name: string) => Promise<void>;
};

const FFMPEG_VERSION = '0.12.15';
const FFMPEG_MODULE_BASE = `https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@${FFMPEG_VERSION}/dist/esm`;
const FFMPEG_CORE_BASE = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/umd';

async function fetchBlobUrl(url: string, type: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Could not download the video editor engine. Check your connection and try again.');
  return URL.createObjectURL(new Blob([await response.arrayBuffer()], { type }));
}

async function createSafariWorkerUrl() {
  const workerResponse = await fetch(`${FFMPEG_MODULE_BASE}/worker.js`);
  if (!workerResponse.ok) throw new Error('Could not download the video editor worker.');
  let source = await workerResponse.text();
  // A module worker created from the CDN is cross-origin and Safari rejects it.
  // Make the worker same-origin (blob URL) and resolve its module imports explicitly.
  source = source
    .replaceAll('"./const.js"', `"${FFMPEG_MODULE_BASE}/const.js"`)
    .replaceAll("'./const.js'", `'${FFMPEG_MODULE_BASE}/const.js'`)
    .replaceAll('"./utils.js"', `"${FFMPEG_MODULE_BASE}/utils.js"`)
    .replaceAll("'./utils.js'", `'${FFMPEG_MODULE_BASE}/utils.js'`)
    .replaceAll('"./errors.js"', `"${FFMPEG_MODULE_BASE}/errors.js"`)
    .replaceAll("'./errors.js'", `'${FFMPEG_MODULE_BASE}/errors.js'`);
  return URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
}

function safeExtension(name: string) {
  const ext = name.split('.').pop()?.toLowerCase() || '';
  return /^[a-z0-9]{1,5}$/.test(ext) ? ext : 'mp4';
}

export default function VideoTrimEditor({ file, onExport }: {
  file: File;
  onExport: (file: File) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [duration, setDuration] = useState(0);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(0);
  const [processing, setProcessing] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [error, setError] = useState('');
  const [engineReady, setEngineReady] = useState(false);
  const ffmpegRef = useRef<FFmpegInstance | null>(null);
  const engineUrlsRef = useRef<string[]>([]);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    setDuration(0);
    setTrimStart(0);
    setTrimEnd(0);
    setError('');
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => () => {
    engineUrlsRef.current.forEach(url => URL.revokeObjectURL(url));
  }, []);

  function updateStart(value: number) {
    const next = Math.max(0, Math.min(value, trimEnd - 0.5));
    setTrimStart(next);
    if (videoRef.current) videoRef.current.currentTime = next;
  }

  function updateEnd(value: number) {
    const next = Math.max(trimStart + 0.5, Math.min(value, duration));
    setTrimEnd(next);
    if (videoRef.current) videoRef.current.currentTime = next;
  }

  async function getEngine() {
    if (ffmpegRef.current) return ffmpegRef.current;
    setProgressText('Loading video editor…');
    const module = await import(/* @vite-ignore */ `${FFMPEG_MODULE_BASE}/index.js`) as {
      FFmpeg: new () => FFmpegInstance;
    };
    const ffmpeg = new module.FFmpeg();
    const [coreURL, wasmURL, classWorkerURL] = await Promise.all([
      fetchBlobUrl(`${FFMPEG_CORE_BASE}/ffmpeg-core.js`, 'text/javascript'),
      fetchBlobUrl(`${FFMPEG_CORE_BASE}/ffmpeg-core.wasm`, 'application/wasm'),
      createSafariWorkerUrl(),
    ]);
    engineUrlsRef.current.push(coreURL, wasmURL, classWorkerURL);
    await ffmpeg.load({ coreURL, wasmURL, classWorkerURL });
    ffmpegRef.current = ffmpeg;
    setEngineReady(true);
    return ffmpeg;
  }

  async function exportTrim() {
    if (!duration || trimEnd - trimStart < 0.5 || processing) return;
    if (file.size > 100 * 1024 * 1024) {
      setError('This video exceeds POPPIT’s 100 MB upload limit. Choose a smaller video.');
      return;
    }
    setProcessing(true);
    setError('');
    try {
      const ffmpeg = await getEngine();
      const inputName = `source.${safeExtension(file.name)}`;
      const outputName = 'poppit-trimmed.mp4';
      setProgressText('Preparing your selected section…');
      await ffmpeg.deleteFile(inputName).catch(() => undefined);
      await ffmpeg.deleteFile(outputName).catch(() => undefined);
      await ffmpeg.writeFile(inputName, new Uint8Array(await file.arrayBuffer()));
      setProgressText('Trimming and exporting MP4…');
      const seconds = Math.max(0.5, trimEnd - trimStart);
      const exitCode = await ffmpeg.exec([
        '-ss', trimStart.toFixed(3),
        '-i', inputName,
        '-t', seconds.toFixed(3),
        '-map', '0:v:0',
        '-map', '0:a?',
        '-c:v', 'libx264',
        '-preset', 'ultrafast',
        '-crf', '24',
        '-c:a', 'aac',
        '-b:a', '128k',
        '-movflags', '+faststart',
        '-threads', '1',
        '-y', outputName,
      ]);
      if (exitCode !== 0) throw new Error('The video editor could not export this file. Try a shorter or smaller clip.');
      const output = await ffmpeg.readFile(outputName);
      await ffmpeg.deleteFile(inputName).catch(() => undefined);
      await ffmpeg.deleteFile(outputName).catch(() => undefined);
      if (typeof output === 'string') throw new Error('The exported video could not be read.');
      const exported = new File([new Uint8Array(output)], 'poppit-trimmed.mp4', {
        type: 'video/mp4',
        lastModified: Date.now(),
      });
      if (!exported.size) throw new Error('The exported video is empty. Please try again.');
      onExport(exported);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Video export failed. Please try again.';
      setError(message.includes('memory') || message.includes('Memory')
        ? 'This clip is too demanding for this device to process. Try a shorter or smaller video.'
        : message);
    } finally {
      setProcessing(false);
      setProgressText('');
    }
  }

  return (
    <section className="video-edit-panel" aria-label="Trim and export video">
      <div className="video-edit-heading">
        <div>
          <strong>Trim your video</strong>
          <small>Select the part you want to publish. Export creates a new MP4.</small>
        </div>
        <span className="video-editor-mark"><Scissors size={17} /> Editor</span>
      </div>
      {previewUrl && (
        <video
          ref={videoRef}
          className="video-edit-preview"
          src={previewUrl}
          controls
          playsInline
          onLoadedMetadata={event => {
            const length = Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0;
            setDuration(length);
            setTrimEnd(length);
          }}
        />
      )}
      {duration > 0 && (
        <div className="video-trim-controls">
          <label>
            <span>Start <strong>{trimStart.toFixed(1)}s</strong></span>
            <input type="range" min={0} max={Math.max(0, trimEnd - 0.5)} step={0.1} value={trimStart} disabled={processing} onChange={event => updateStart(Number(event.target.value))} />
          </label>
          <label>
            <span>End <strong>{trimEnd.toFixed(1)}s</strong></span>
            <input type="range" min={Math.min(duration, trimStart + 0.5)} max={duration} step={0.1} value={trimEnd} disabled={processing} onChange={event => updateEnd(Number(event.target.value))} />
          </label>
          <div className="video-trim-summary">
            <span>Selected length</span>
            <strong>{Math.max(0, trimEnd - trimStart).toFixed(1)} seconds</strong>
          </div>
        </div>
      )}
      <button type="button" className="primary-btn video-export-button" onClick={exportTrim} disabled={!duration || processing || trimEnd - trimStart < 0.5}>
        <Scissors size={16} /> {processing ? 'Exporting clip…' : 'Trim & export video'}
      </button>
      {processing && <p className="video-edit-note" role="status" aria-live="polite">{progressText || 'Processing video on this device. Keep this page open.'}</p>}
      {engineReady && <p className="video-edit-note"><Volume2 size={13} /> The selected clip retains its original audio when present.</p>}
      {error && <p className="video-editor-error" role="alert">{error}</p>}
      <p className="video-edit-note">Video processing happens in your browser. Large clips may take time or exceed your device’s available memory.</p>
    </section>
  );
}
