import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft, Check, ChevronDown, Crop, Music2, Pause, Play,
  Scissors, Sparkles, Type, Volume2, VolumeX,
} from 'lucide-react';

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

async function createWorkerUrl() {
  const response = await fetch(`${FFMPEG_MODULE_BASE}/worker.js`);
  if (!response.ok) throw new Error('Could not download the video editor worker.');
  let source = await response.text();
  for (const name of ['const', 'utils', 'errors']) {
    source = source.replaceAll(`"./${name}.js"`, `"${FFMPEG_MODULE_BASE}/${name}.js"`)
      .replaceAll(`'./${name}.js'`, `'${FFMPEG_MODULE_BASE}/${name}.js'`);
  }
  return URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
}

function safeExtension(name: string) {
  const ext = name.split('.').pop()?.toLowerCase() || '';
  return /^[a-z0-9]{1,5}$/.test(ext) ? ext : 'mp4';
}

function clock(value: number) {
  const safe = Number.isFinite(value) ? Math.max(0, value) : 0;
  return `${Math.floor(safe / 60)}:${(safe % 60).toFixed(1).padStart(4, '0')}`;
}

export default function VideoTrimEditor({ file, onExport }: {
  file: File;
  onExport: (file: File) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const ffmpegRef = useRef<FFmpegInstance | null>(null);
  const engineUrlsRef = useRef<string[]>([]);
  const [previewUrl, setPreviewUrl] = useState('');
  const [duration, setDuration] = useState(0);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(0);
  const [playhead, setPlayhead] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [thumbnails, setThumbnails] = useState<string[]>([]);
  const [processing, setProcessing] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [error, setError] = useState('');
  const [engineReady, setEngineReady] = useState(false);
  const [activeTool, setActiveTool] = useState<'trim' | 'cover' | 'sound'>('trim');

  useEffect(() => {
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    setDuration(0); setTrimStart(0); setTrimEnd(0); setPlayhead(0);
    setThumbnails([]); setError('');
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => () => {
    engineUrlsRef.current.forEach(url => URL.revokeObjectURL(url));
  }, []);

  async function makeFilmstrip(video: HTMLVideoElement, length: number) {
    const canvas = document.createElement('canvas');
    canvas.width = 96; canvas.height = 144;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const frames: string[] = [];
    const count = 8;
    for (let index = 0; index < count; index++) {
      const time = Math.min(Math.max(0, length - 0.08), (length * index) / count);
      video.currentTime = time;
      await new Promise<void>(resolve => {
        const done = () => { video.removeEventListener('seeked', done); resolve(); };
        video.addEventListener('seeked', done, { once: true });
        window.setTimeout(done, 900);
      });
      try {
        const scale = Math.max(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
        const width = video.videoWidth * scale;
        const height = video.videoHeight * scale;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(video, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
        frames.push(canvas.toDataURL('image/jpeg', 0.62));
      } catch { /* Keep the editor usable if a browser cannot create preview frames. */ }
    }
    setThumbnails(frames);
    video.currentTime = 0;
  }

  async function getEngine() {
    if (ffmpegRef.current) return ffmpegRef.current;
    setProgressText('Preparing the video export engine…');
    const module = await import(/* @vite-ignore */ `${FFMPEG_MODULE_BASE}/index.js`) as { FFmpeg: new () => FFmpegInstance };
    const ffmpeg = new module.FFmpeg();
    const [coreURL, wasmURL, classWorkerURL] = await Promise.all([
      fetchBlobUrl(`${FFMPEG_CORE_BASE}/ffmpeg-core.js`, 'text/javascript'),
      fetchBlobUrl(`${FFMPEG_CORE_BASE}/ffmpeg-core.wasm`, 'application/wasm'),
      createWorkerUrl(),
    ]);
    engineUrlsRef.current.push(coreURL, wasmURL, classWorkerURL);
    await ffmpeg.load({ coreURL, wasmURL, classWorkerURL });
    ffmpegRef.current = ffmpeg;
    setEngineReady(true);
    return ffmpeg;
  }

  function seek(value: number) {
    const next = Math.max(trimStart, Math.min(value, trimEnd));
    setPlayhead(next);
    if (videoRef.current) videoRef.current.currentTime = next;
  }

  function changeStart(value: number) {
    const next = Math.max(0, Math.min(value, trimEnd - 0.5));
    setTrimStart(next);
    if (playhead < next) seek(next);
  }

  function changeEnd(value: number) {
    const next = Math.min(duration, Math.max(value, trimStart + 0.5));
    setTrimEnd(next);
    if (playhead > next) seek(next);
  }

  async function exportTrim() {
    if (!duration || trimEnd - trimStart < 0.5 || processing) return;
    if (file.size > 100 * 1024 * 1024) {
      setError('This video exceeds POPPIT’s 100 MB upload limit. Choose a smaller video.');
      return;
    }
    setProcessing(true); setError('');
    try {
      const ffmpeg = await getEngine();
      const inputName = `source.${safeExtension(file.name)}`;
      const outputName = 'poppit-edited.mp4';
      await ffmpeg.deleteFile(inputName).catch(() => undefined);
      await ffmpeg.deleteFile(outputName).catch(() => undefined);
      setProgressText('Loading your video…');
      await ffmpeg.writeFile(inputName, new Uint8Array(await file.arrayBuffer()));
      setProgressText('Rendering your trimmed video…');
      const exitCode = await ffmpeg.exec([
        '-ss', trimStart.toFixed(3), '-i', inputName, '-t', (trimEnd - trimStart).toFixed(3),
        '-map', '0:v:0', '-map', '0:a?', '-c:v', 'libx264', '-preset', 'ultrafast',
        '-crf', '24', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart',
        '-threads', '1', '-y', outputName,
      ]);
      if (exitCode !== 0) throw new Error('POPPIT could not export this clip. Try a shorter or smaller video.');
      const output = await ffmpeg.readFile(outputName);
      await ffmpeg.deleteFile(inputName).catch(() => undefined);
      await ffmpeg.deleteFile(outputName).catch(() => undefined);
      if (typeof output === 'string') throw new Error('The exported video could not be read.');
      const exported = new File([new Uint8Array(output)], 'poppit-edited.mp4', { type: 'video/mp4', lastModified: Date.now() });
      if (!exported.size) throw new Error('The exported video is empty. Please try again.');
      onExport(exported);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Video export failed. Please try again.';
      setError(message.includes('memory') || message.includes('Memory')
        ? 'This clip is too demanding for this device. Try a shorter or smaller video.' : message);
    } finally { setProcessing(false); setProgressText(''); }
  }

  return (
    <section className="poppit-studio" aria-label="POPPIT video editor">
      <header className="studio-topbar">
        <div className="studio-brand"><span className="studio-brand-mark">P.</span><span><strong>POPPIT Studio</strong><small>Make it yours</small></span></div>
        <span className="studio-step">EDIT CLIP</span>
        <button type="button" className="studio-export-top" onClick={exportTrim} disabled={!duration || processing}>
          {processing ? 'Exporting…' : 'Next'} <Check size={16} />
        </button>
      </header>

      <div className="studio-preview-stage">
        {previewUrl && <video
          ref={videoRef} className="studio-video-preview" src={previewUrl}
          playsInline preload="metadata" muted={muted}
          onLoadedMetadata={event => {
            const video = event.currentTarget;
            const length = Number.isFinite(video.duration) ? video.duration : 0;
            setDuration(length); setTrimEnd(length); setPlayhead(0);
            void makeFilmstrip(video, length);
          }}
          onTimeUpdate={event => {
            const current = event.currentTarget.currentTime;
            setPlayhead(current);
            if (current >= trimEnd) { event.currentTarget.pause(); setPlaying(false); seek(trimStart); }
          }}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
        />}
        <button type="button" className="studio-play-button" onClick={() => {
          const video = videoRef.current; if (!video) return;
          if (video.paused) { if (video.currentTime < trimStart || video.currentTime >= trimEnd) video.currentTime = trimStart; void video.play(); }
          else video.pause();
        }} aria-label={playing ? 'Pause preview' : 'Play preview'}>
          {playing ? <Pause size={22} fill="currentColor" /> : <Play size={22} fill="currentColor" />}
        </button>
        <span className="studio-preview-tag">PREVIEW</span>
        <button type="button" className="studio-mute-button" onClick={() => setMuted(value => !value)} aria-label={muted ? 'Unmute preview' : 'Mute preview'}>
          {muted ? <VolumeX size={17} /> : <Volume2 size={17} />}
        </button>
      </div>

      <div className="studio-toolrail">
        <button type="button" className={activeTool === 'trim' ? 'selected' : ''} onClick={() => setActiveTool('trim')}><Scissors size={19} /><span>Trim</span></button>
        <button type="button" className={activeTool === 'cover' ? 'selected' : ''} onClick={() => setActiveTool('cover')}><Crop size={19} /><span>Cover</span></button>
        <button type="button" className={activeTool === 'sound' ? 'selected' : ''} onClick={() => setActiveTool('sound')}><Music2 size={19} /><span>Sound</span></button>
        <button type="button" className="studio-tool-disabled" disabled title="Text tools are coming next"><Type size={19} /><span>Text</span></button>
        <button type="button" className="studio-tool-disabled" disabled title="Effects are coming next"><Sparkles size={19} /><span>Effects</span></button>
      </div>

      <div className="studio-timeline-panel">
        <div className="studio-timeline-heading">
          <strong>{activeTool === 'trim' ? 'Timeline' : activeTool === 'cover' ? 'Choose cover frame' : 'Original sound'}</strong>
          <span>{clock(playhead)} <i>/</i> {clock(duration)}</span>
        </div>
        {activeTool === 'trim' && <>
          <div className="studio-filmstrip" aria-label="Video frame timeline">
            {thumbnails.length ? thumbnails.map((src, index) => <img key={index} src={src} alt="" /> : <span className="studio-filmstrip-loading">Preparing video frames…</span>}
            <div className="studio-trim-shade studio-shade-left" style={{ width: duration ? `${trimStart / duration * 100}%` : '0%' }} />
            <div className="studio-trim-shade studio-shade-right" style={{ left: duration ? `${trimEnd / duration * 100}%` : '100%' }} />
            <div className="studio-playhead" style={{ left: duration ? `${playhead / duration * 100}%` : '0%' }} />
          </div>
          <div className="studio-range-controls">
            <label><span>IN</span><input aria-label="Trim start" type="range" min="0" max={Math.max(0, trimEnd - 0.5)} step="0.1" value={trimStart} disabled={processing} onChange={event => changeStart(Number(event.target.value))} /></label>
            <label><span>OUT</span><input aria-label="Trim end" type="range" min={Math.min(duration, trimStart + 0.5)} max={duration || 0.5} step="0.1" value={trimEnd || 0.5} disabled={processing || !duration} onChange={event => changeEnd(Number(event.target.value))} /></label>
          </div>
          <label className="studio-scrub"><span>Preview position</span><input type="range" min={trimStart} max={Math.max(trimStart + 0.01, trimEnd)} step="0.1" value={Math.min(playhead, trimEnd)} onChange={event => seek(Number(event.target.value))} /></label>
          <div className="studio-trim-footer"><span>Selected clip</span><strong>{clock(Math.max(0, trimEnd - trimStart))}</strong><span>Original {clock(duration)}</span></div>
        </>}
        {activeTool === 'cover' && <div className="studio-cover-tool">
          <p>Move the preview to the frame you want people to see on your post.</p>
          <input aria-label="Choose cover frame" type="range" min={0} max={Math.max(0.1, duration)} step="0.1" value={Math.min(playhead, duration)} onChange={event => seek(Number(event.target.value))} />
          <span>Cover preview: {clock(playhead)}</span>
        </div>}
        {activeTool === 'sound' && <div className="studio-sound-tool">
          <Volume2 size={20} /><div><strong>Original video sound</strong><small>{muted ? 'Muted in preview only' : 'Included in exported video'}</small></div>
          <button type="button" onClick={() => setMuted(value => !value)}>{muted ? 'Unmute preview' : 'Mute preview'}</button>
        </div>}
      </div>

      <div className="studio-bottom">
        <div className="studio-bottom-copy"><strong>Ready to make your post?</strong><small>Trim your clip, check the preview, then continue to your caption.</small></div>
        <button type="button" className="studio-render-button" onClick={exportTrim} disabled={!duration || processing || trimEnd - trimStart < 0.5}>
          <Scissors size={17} /> {processing ? 'Exporting clip…' : 'Export edited video'}
        </button>
        {processing && <p className="studio-progress" role="status">{progressText || 'Rendering your clip. Keep POPPIT open.'}</p>}
        {engineReady && <p className="studio-progress"><Volume2 size={13} /> Original audio is retained in the exported clip.</p>}
        {error && <p className="studio-error" role="alert">{error}</p>}
        <small className="studio-limit-note">MP4 export · Maximum source size 100 MB · Video is processed on this device.</small>
      </div>
    </section>
  );
}
