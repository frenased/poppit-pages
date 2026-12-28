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

export default function VideoTrimEditor({ file, caption, onExport }: {
  file: File;
  caption: string;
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
  const [activeTool, setActiveTool] = useState<'trim' | 'cover' | 'sound' | 'text'>('trim');
  const [overlayText, setOverlayText] = useState('');
  const [overlayColor, setOverlayColor] = useState('#ffffff');
  const [overlayPosition, setOverlayPosition] = useState<'top' | 'middle' | 'bottom'>('middle');
  const [musicFile, setMusicFile] = useState<File | null>(null);
  const [musicVolume, setMusicVolume] = useState(0.35);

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
    if (musicFile && musicFile.size > 25 * 1024 * 1024) {
      setError('Your added sound exceeds POPPIT’s 25 MB audio limit. Choose a smaller audio file.');
      return;
    }
    setProcessing(true); setError('');
    try {
      const ffmpeg = await getEngine();
      const inputName = `source.${safeExtension(file.name)}`;
      const outputName = 'poppit-edited.mp4';
      const overlayName = 'poppit-text.png';
      const musicName = musicFile ? `poppit-sound.${safeExtension(musicFile.name)}` : '';
      await ffmpeg.deleteFile(inputName).catch(() => undefined);
      await ffmpeg.deleteFile(outputName).catch(() => undefined);
      await ffmpeg.deleteFile(overlayName).catch(() => undefined);
      if (musicName) await ffmpeg.deleteFile(musicName).catch(() => undefined);
      await ffmpeg.deleteFile(overlayName).catch(() => undefined);
      if (musicName) await ffmpeg.deleteFile(musicName).catch(() => undefined);
      setProgressText('Loading your video…');
      await ffmpeg.writeFile(inputName, new Uint8Array(await file.arrayBuffer()));
      let overlayAdded = false;
      if (overlayText.trim() && videoRef.current?.videoWidth && videoRef.current?.videoHeight) {
        const canvas = document.createElement('canvas');
        canvas.width = videoRef.current.videoWidth; canvas.height = videoRef.current.videoHeight;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const fontSize = Math.max(28, Math.round(canvas.width * 0.065));
          ctx.font = `800 ${fontSize}px system-ui, sans-serif`;
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          const words = overlayText.trim().split(/\\s+/); const lines: string[] = []; let line = '';
          for (const word of words) { const test = line ? `${line} ${word}` : word; if (ctx.measureText(test).width > canvas.width * 0.82 && line) { lines.push(line); line = word; } else line = test; }
          if (line) lines.push(line);
          const lineHeight = fontSize * 1.2;
          const centerY = overlayPosition === 'top' ? canvas.height * .18 : overlayPosition === 'bottom' ? canvas.height * .82 : canvas.height * .5;
          ctx.lineJoin = 'round'; ctx.lineWidth = Math.max(4, fontSize * .12); ctx.strokeStyle = 'rgba(0,0,0,.78)'; ctx.fillStyle = overlayColor;
          lines.forEach((item, index) => { const y = centerY + (index - (lines.length - 1) / 2) * lineHeight; ctx.strokeText(item, canvas.width / 2, y, canvas.width * .86); ctx.fillText(item, canvas.width / 2, y, canvas.width * .86); });
          const png = await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Could not render text overlay.')), 'image/png'));
          await ffmpeg.writeFile(overlayName, new Uint8Array(await png.arrayBuffer())); overlayAdded = true;
        }
      }
      if (musicFile) await ffmpeg.writeFile(musicName, new Uint8Array(await musicFile.arrayBuffer()));
      setProgressText('Rendering your edited video…');
      const args = ['-ss', trimStart.toFixed(3), '-i', inputName];
      if (overlayAdded) args.push('-loop', '1', '-i', overlayName);
      if (musicFile) args.push('-stream_loop', '-1', '-i', musicName);
      args.push('-t', (trimEnd - trimStart).toFixed(3));
      if (overlayAdded && musicFile) args.push('-filter_complex', `[0:v][1:v]overlay=0:0:shortest=1[v];[0:a:0]volume=1[a0];[2:a:0]volume=${musicVolume}[a1];[a0][a1]amix=inputs=2:duration=first:dropout_transition=2[a]`, '-map', '[v]', '-map', '[a]');
      else if (overlayAdded) args.push('-filter_complex', '[0:v][1:v]overlay=0:0:shortest=1[v]', '-map', '[v]', '-map', '0:a?');
      else if (musicFile) args.push('-filter_complex', `[0:a:0]volume=1[a0];[1:a:0]volume=${musicVolume}[a1];[a0][a1]amix=inputs=2:duration=first:dropout_transition=2[a]`, '-map', '0:v:0', '-map', '[a]');
      else args.push('-map', '0:v:0', '-map', '0:a?');
      args.push('-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '24', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', '-threads', '1', '-y', outputName);
      let exitCode = await ffmpeg.exec(args);
      if (exitCode !== 0 && musicFile) {
        setProgressText('Retrying audio export with your selected sound…');
        const fallback = ['-ss', trimStart.toFixed(3), '-i', inputName];
        if (overlayAdded) fallback.push('-loop', '1', '-i', overlayName);
        fallback.push('-stream_loop', '-1', '-i', musicName, '-t', (trimEnd - trimStart).toFixed(3));
        if (overlayAdded) fallback.push('-filter_complex', '[0:v][1:v]overlay=0:0:shortest=1[v]', '-map', '[v]'); else fallback.push('-map', '0:v:0');
        fallback.push('-map', overlayAdded ? '2:a:0' : '1:a:0', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '24', '-c:a', 'aac', '-b:a', '128k', '-shortest', '-movflags', '+faststart', '-threads', '1', '-y', outputName);
        exitCode = await ffmpeg.exec(fallback);
      }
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
        <button type="button" className={activeTool === 'text' ? 'selected' : ''} onClick={() => setActiveTool('text')}><Type size={19} /><span>Text</span></button>
        <button type="button" className="studio-tool-disabled" disabled title="Effects are coming next"><Sparkles size={19} /><span>Effects</span></button>
      </div>

      <div className="studio-timeline-panel">
        <div className="studio-timeline-heading">
          <strong>{activeTool === 'trim' ? 'Timeline' : activeTool === 'cover' ? 'Choose cover frame' : 'Original sound'}</strong>
          <span>{clock(playhead)} <i>/</i> {clock(duration)}</span>
        </div>
        {activeTool === 'trim' && <>
          <div className="studio-filmstrip" aria-label="Video frame timeline">
            {thumbnails.length ? thumbnails.map((src, index) => <img key={index} src={src} alt="" />) : <span className="studio-filmstrip-loading">Preparing video frames…</span>}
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
        {activeTool === 'sound' && <div className="studio-sound-tool studio-sound-library">
          <Volume2 size={20} /><div><strong>{musicFile ? musicFile.name : 'Add your own sound'}</strong><small>{musicFile ? 'Selected sound will be added during export.' : 'Choose an audio file from your device.'}</small></div>
          <label className="studio-audio-pick">{musicFile ? 'Change sound' : 'Add sound'}<input type="file" accept="audio/*,.mp3,.m4a,.wav,.aac,.ogg" onChange={event => setMusicFile(event.target.files?.[0] || null)} /></label>
          {musicFile && <button type="button" onClick={() => setMusicFile(null)}>Remove</button>}
        </div>}
        {activeTool === 'sound' && <label className="studio-volume-control"><span>Added sound volume</span><input type="range" min="0" max="1" step="0.05" value={musicVolume} onChange={event => setMusicVolume(Number(event.target.value))} /><small>{Math.round(musicVolume * 100)}%</small></label>}
        {activeTool === 'text' && <div className="studio-text-tools">
          <label>Text on screen<textarea value={overlayText} onChange={event => setOverlayText(event.target.value.slice(0,120))} maxLength={120} placeholder="Type words to show on your video…" /></label>
          <div className="studio-text-options"><label>Text colour<input aria-label="Text colour" type="color" value={overlayColor} onChange={event => setOverlayColor(event.target.value)} /></label><label>Position<select value={overlayPosition} onChange={event => setOverlayPosition(event.target.value as 'top'|'middle'|'bottom')}><option value="top">Top</option><option value="middle">Middle</option><option value="bottom">Bottom</option></select></label></div>
          <small>Text is shown in the preview and burned into the exported MP4. Maximum 120 characters per overlay.</small>
        </div>}
      </div>

      <div className="studio-bottom">
        <div className="studio-caption-preview"><strong>Caption preview</strong><p>{caption.trim() || 'Your video description will appear here…'}</p><small>{caption.length}/2,200 characters · This description appears with your published video.</small></div>
        <div className="studio-bottom-copy"><strong>Ready to make your post?</strong><small>Trim, add text and sound, then export before publishing.</small></div>
        <button type="button" className="studio-render-button" onClick={exportTrim} disabled={!duration || processing || trimEnd - trimStart < 0.5}>
          <Scissors size={17} /> {processing ? 'Exporting clip…' : 'Export edited video'}
        </button>
        {processing && <p className="studio-progress" role="status">{progressText || 'Rendering your clip. Keep POPPIT open.'}</p>}
        {engineReady && <p className="studio-progress"><Volume2 size={13} /> Original audio is retained in the exported clip.</p>}
        {error && <p className="studio-error" role="alert">{error}</p>}
        <small className="studio-limit-note">MP4 export · Maximum source video: 100 MB · Caption: 2,200 characters · On-screen text: 120 characters · Audio file: 25 MB max.</small>
      </div>
    </section>
  );
}
