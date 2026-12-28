import { useEffect, useRef, useState } from 'react';
import { Check, Image as ImageIcon, Music2, Type, Volume2, X, Smile, Film } from 'lucide-react';

type FFmpegInstance = {
  load: (config: { coreURL: string; wasmURL: string; classWorkerURL?: string }) => Promise<void>;
  writeFile: (name: string, data: Uint8Array) => Promise<void>;
  exec: (args: string[]) => Promise<number>;
  readFile: (name: string) => Promise<Uint8Array | string>;
  deleteFile: (name: string) => Promise<void>;
};
type StickerLayer = { id: string; kind: 'emoji' | 'gif'; value: string; url: string; x: number; y: number; file?: File };
const MAX_BYTES = 100 * 1024 * 1024;
const MAX_AUDIO_BYTES = 25 * 1024 * 1024;
const DURATION = 8;
const EMOJIS = ['✨','💖','😂','🎉','🌟','🔥','👑','🌸','😎','🤩','👏','🫶','💫','🦋','🌈','💎','⭐','🎀','🍓','🐻','☁️','🪩','💐','🥳'];
const MODULE_BASE = 'https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.15/dist/esm';
const CORE_BASE = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/umd';

async function blobUrl(url: string, type: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Could not download the photo export engine. Check your connection and try again.');
  return URL.createObjectURL(new Blob([await response.arrayBuffer()], { type }));
}
async function workerUrl() {
  const response = await fetch(`${MODULE_BASE}/worker.js`);
  if (!response.ok) throw new Error('Could not download the export worker.');
  let source = await response.text();
  for (const name of ['const', 'utils', 'errors']) {
    source = source.replaceAll(`"./${name}.js"`, `"${MODULE_BASE}/${name}.js"`)
      .replaceAll(`'./${name}.js'`, `'${MODULE_BASE}/${name}.js'`);
  }
  return URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
}
function extension(name: string) {
  const ext = name.split('.').pop()?.toLowerCase() || 'dat';
  return /^[a-z0-9]{1,5}$/.test(ext) ? ext : 'dat';
}

export default function PhotoStudio({ file, caption, onExport }: {
  file: File; caption: string; onExport: (file: File) => void;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const ffmpegRef = useRef<FFmpegInstance | null>(null);
  const engineUrls = useRef<string[]>([]);
  const [photoUrl, setPhotoUrl] = useState('');
  const [text, setText] = useState('');
  const [textColor, setTextColor] = useState('#ffffff');
  const [textPosition, setTextPosition] = useState<'top'|'middle'|'bottom'>('middle');
  const [layers, setLayers] = useState<StickerLayer[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [music, setMusic] = useState<File|null>(null);
  const [musicUrl, setMusicUrl] = useState('');
  const [volume, setVolume] = useState(0.7);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    const url = URL.createObjectURL(file); setPhotoUrl(url); setError('');
    return () => URL.revokeObjectURL(url);
  }, [file]);
  useEffect(() => () => {
    layers.filter(layer => layer.kind === 'gif').forEach(layer => URL.revokeObjectURL(layer.url));
    engineUrls.current.forEach(URL.revokeObjectURL);
  }, []);
  useEffect(() => {
    if (!music) { setMusicUrl(''); return; }
    const url = URL.createObjectURL(music); setMusicUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [music]);
  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = volume;
  }, [volume, musicUrl]);
  useEffect(() => {
    if (previewPlaying && music && audioRef.current) { audioRef.current.currentTime = 0; audioRef.current.volume = volume; void audioRef.current.play().catch(() => setError('Tap preview again to allow audio playback.')); }
    else audioRef.current?.pause();
  }, [previewPlaying, music, volume]);

  function addEmoji(emoji: string) {
    const layer: StickerLayer = { id: crypto.randomUUID(), kind: 'emoji', value: emoji, url: '', x: 50, y: 50 };
    setLayers(old => [...old, layer]); setSelectedId(layer.id);
  }
  function addGifs(files: FileList|null) {
    if (!files) return;
    const incoming = Array.from(files).filter(item => item.type === 'image/gif');
    if (!incoming.length) { setError('Choose GIF sticker files.'); return; }
    if (layers.filter(item => item.kind === 'gif').length + incoming.length > 5) { setError('Add up to 5 animated GIF stickers to one photo.'); return; }
    const next = incoming.map(item => ({ id: crypto.randomUUID(), kind: 'gif' as const, value: item.name, url: URL.createObjectURL(item), x: 50, y: 50, file: item }));
    setLayers(old => [...old, ...next]); setSelectedId(next[next.length - 1].id); setError('');
  }
  function moveLayer(event: React.PointerEvent<HTMLDivElement>, id: string) {
    const bounds = stageRef.current?.getBoundingClientRect(); if (!bounds) return;
    const x = Math.max(5, Math.min(95, ((event.clientX - bounds.left) / bounds.width) * 100));
    const y = Math.max(5, Math.min(95, ((event.clientY - bounds.top) / bounds.height) * 100));
    setLayers(old => old.map(layer => layer.id === id ? { ...layer, x, y } : layer));
  }
  function removeLayer(id: string) {
    setLayers(old => { const found = old.find(layer => layer.id === id); if (found?.kind === 'gif') URL.revokeObjectURL(found.url); return old.filter(layer => layer.id !== id); });
    if (selectedId === id) setSelectedId('');
  }
  async function getEngine() {
    if (ffmpegRef.current) return ffmpegRef.current;
    setProgress('Preparing the video export engine…');
    const module = await import(/* @vite-ignore */ `${MODULE_BASE}/index.js`) as { FFmpeg: new () => FFmpegInstance };
    const ffmpeg = new module.FFmpeg();
    const [coreURL, wasmURL, classWorkerURL] = await Promise.all([
      blobUrl(`${CORE_BASE}/ffmpeg-core.js`, 'text/javascript'),
      blobUrl(`${CORE_BASE}/ffmpeg-core.wasm`, 'application/wasm'),
      workerUrl(),
    ]);
    engineUrls.current.push(coreURL, wasmURL, classWorkerURL);
    await ffmpeg.load({ coreURL, wasmURL, classWorkerURL }); ffmpegRef.current = ffmpeg; return ffmpeg;
  }
  async function exportPhoto() {
    if (busy) return;
    if (file.size > MAX_BYTES) { setError('This photo exceeds POPPIT’s 100 MB limit. Choose a smaller image.'); return; }
    if (music && music.size > MAX_AUDIO_BYTES) { setError('Music files must be 25 MB or smaller.'); return; }
    setBusy(true); setError('');
    try {
      const image = new Image(); image.src = photoUrl;
      await new Promise<void>((resolve,reject) => { image.onload=()=>resolve(); image.onerror=()=>reject(new Error('Could not open this photo.')); });
      const canvas=document.createElement('canvas');
      const scale=Math.min(1, 4096/Math.max(image.naturalWidth,image.naturalHeight));
      canvas.width=Math.max(1,Math.round(image.naturalWidth*scale)); canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
      const ctx=canvas.getContext('2d'); if(!ctx) throw new Error('Photo editing is not available in this browser.');
      ctx.drawImage(image,0,0,canvas.width,canvas.height);
      const fontSize=Math.max(24,Math.round(canvas.width*.065));
      const hasMotion=Boolean(music)||layers.some(layer=>layer.kind==='gif');
      if(text.trim() && !hasMotion) {
        ctx.font=`800 ${fontSize}px system-ui,sans-serif`; ctx.textAlign='center'; ctx.textBaseline='middle';
        const words=text.trim().split(/\\s+/); const lines:string[]=[]; let line='';
        for(const word of words){const candidate=line?`${line} ${word}`:word;if(ctx.measureText(candidate).width>canvas.width*.82&&line){lines.push(line);line=word;}else line=candidate;}
        if(line)lines.push(line);
        const center=textPosition==='top'?canvas.height*.18:textPosition==='bottom'?canvas.height*.82:canvas.height*.5;
        ctx.lineJoin='round';ctx.lineWidth=Math.max(4,fontSize*.12);ctx.strokeStyle='rgba(0,0,0,.8)';ctx.fillStyle=textColor;
        lines.forEach((item,index)=>{const y=center+(index-(lines.length-1)/2)*fontSize*1.2;ctx.strokeText(item,canvas.width/2,y,canvas.width*.86);ctx.fillText(item,canvas.width/2,y,canvas.width*.86);});
      }
      // Emoji stickers are rendered into the photo; animated GIF layers remain separate video overlays.
      layers.filter(layer=>layer.kind==='emoji').forEach(layer=>{
        const size=Math.round(canvas.width*.15);ctx.font=`${size}px system-ui,sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';
        ctx.shadowColor='rgba(0,0,0,.35)';ctx.shadowBlur=size*.16;
        ctx.fillText(layer.value,canvas.width*layer.x/100,canvas.height*layer.y/100,size*1.8);ctx.shadowBlur=0;
      });
      const still=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('Could not render this photo.')),'image/jpeg',.92));
      if(!hasMotion) {
        const output=new File([still],'poppit-edited-photo.jpg',{type:'image/jpeg',lastModified:Date.now()});
        if(output.size>MAX_BYTES)throw new Error('The edited photo exceeds POPPIT’s 100 MB limit.');
        onExport(output); return;
      }
      const ffmpeg=await getEngine();
      const input='poppit-still.jpg', output='poppit-photo-video.mp4', overlay='poppit-overlays.png';
      const gifLayers=layers.filter(layer=>layer.kind==='gif'&&layer.file);
      const musicName=music?`poppit-music.${extension(music.name)}`:'';
      for(const name of [input,output,overlay,musicName,...gifLayers.map((_,i)=>`sticker-${i}.gif`)].filter(Boolean)) await ffmpeg.deleteFile(name).catch(()=>undefined);
      setProgress('Preparing photo and sticker layers…');
      await ffmpeg.writeFile(input,new Uint8Array(await still.arrayBuffer()));
      // Render text and emoji into a transparent overlay for crisp compositing.
      const overlayCanvas=document.createElement('canvas');overlayCanvas.width=canvas.width;overlayCanvas.height=canvas.height;
      const overlayCtx=overlayCanvas.getContext('2d');if(!overlayCtx)throw new Error('Could not prepare sticker overlays.');
      if(text.trim()){
        overlayCtx.font=`800 ${fontSize}px system-ui,sans-serif`;overlayCtx.textAlign='center';overlayCtx.textBaseline='middle';
        const words=text.trim().split(/\\s+/);const lines:string[]=[];let line='';
        for(const word of words){const candidate=line?`${line} ${word}`:word;if(overlayCtx.measureText(candidate).width>canvas.width*.82&&line){lines.push(line);line=word;}else line=candidate;}
        if(line)lines.push(line);const center=textPosition==='top'?canvas.height*.18:textPosition==='bottom'?canvas.height*.82:canvas.height*.5;
        overlayCtx.lineJoin='round';overlayCtx.lineWidth=Math.max(4,fontSize*.12);overlayCtx.strokeStyle='rgba(0,0,0,.8)';overlayCtx.fillStyle=textColor;
        lines.forEach((item,index)=>{const y=center+(index-(lines.length-1)/2)*fontSize*1.2;overlayCtx.strokeText(item,canvas.width/2,y,canvas.width*.86);overlayCtx.fillText(item,canvas.width/2,y,canvas.width*.86);});
      }
      const png=await new Promise<Blob>((resolve,reject)=>overlayCanvas.toBlob(blob=>blob?resolve(blob):reject(new Error('Could not create overlay image.')),'image/png'));
      await ffmpeg.writeFile(overlay,new Uint8Array(await png.arrayBuffer()));
      for(let i=0;i<gifLayers.length;i++) await ffmpeg.writeFile(`sticker-${i}.gif`,new Uint8Array(await gifLayers[i].file!.arrayBuffer()));
      if(music)await ffmpeg.writeFile(musicName,new Uint8Array(await music.arrayBuffer()));
      setProgress('Rendering your photo video with sound and animated stickers…');
      const args=['-loop','1','-framerate','30','-t',String(DURATION),'-i',input,'-loop','1','-framerate','30','-t',String(DURATION),'-i',overlay];
      gifLayers.forEach((_,i)=>args.push('-ignore_loop','0','-i',`sticker-${i}.gif`));
      if(music)args.push('-stream_loop','-1','-i',musicName);
      const filters:string[]=['[0:v][1:v]overlay=0:0:shortest=1[v1]'];
      let previous='v1';
      gifLayers.forEach((layer,i)=>{
        const inputIndex=i+2;const outputLabel=`v${i+2}`;
        filters.push(`[${inputIndex}:v]scale=${Math.max(90,Math.round(canvas.width*.24))}:-1[gif${i}]`);
        filters.push(`[${previous}][gif${i}]overlay=x=W*${(layer.x/100).toFixed(3)}-w/2:y=H*${(layer.y/100).toFixed(3)}-h/2:shortest=1[${outputLabel}]`);
        previous=outputLabel;
      });
      if(gifLayers.length||text.trim())args.push('-filter_complex',filters.join(';'));
      const audioIndex=2+gifLayers.length;
      if(music){args.push('-map',gifLayers.length||text.trim()? `[${previous}]`:'0:v:0','-map',`${audioIndex}:a:0`,'-af',`volume=${volume}`);}
      else args.push('-map',gifLayers.length||text.trim()? `[${previous}]`:'0:v:0','-an');
      args.push('-t',String(DURATION),'-r','30','-c:v','libx264','-preset','ultrafast','-crf','25','-pix_fmt','yuv420p','-c:a','aac','-b:a','128k','-movflags','+faststart','-threads','1','-y',output);
      const code=await ffmpeg.exec(args);
      if(code!==0)throw new Error('Could not export this photo video. Try fewer GIF stickers or a smaller music file.');
      const result=await ffmpeg.readFile(output);if(typeof result==='string')throw new Error('The exported video could not be read.');
      const exported=new File([new Uint8Array(result)],'poppit-photo-with-sound.mp4',{type:'video/mp4',lastModified:Date.now()});
      if(!exported.size||exported.size>MAX_BYTES)throw new Error('The exported video is empty or exceeds POPPIT’s 100 MB limit. Try shorter/smaller media.');
      onExport(exported);
    } catch(cause) {
      const message=cause instanceof Error?cause.message:'Photo export failed. Please try again.';
      setError(message.includes('memory')||message.includes('Memory')?'This edit is too demanding for this device. Try fewer stickers or a smaller photo.':message);
    } finally {setBusy(false);setProgress('');}
  }
  return <section className="poppit-studio photo-studio" aria-label="POPPIT photo editor">
    <header className="studio-topbar"><div className="studio-brand"><span className="studio-brand-mark">P.</span><span><strong>POPPIT Studio</strong><small>Make your photo yours</small></span></div><span className="studio-step">EDIT PHOTO</span><button type="button" className="studio-export-top" onClick={exportPhoto} disabled={busy}>{busy?'Exporting…':'Next'} <Check size={16}/></button></header>
    <div ref={stageRef} className="studio-preview-stage photo-studio-stage">
      {photoUrl&&<img className="studio-photo-preview" src={photoUrl} alt="Photo post preview"/>}
      {text.trim()&&<div className={`studio-text-overlay studio-text-${textPosition}`} style={{color:textColor}}>{text}</div>}
      {layers.map(layer=><div key={layer.id} role="button" tabIndex={0} aria-label={layer.kind==='gif'?'GIF sticker':'Emoji sticker'} className={`photo-sticker-layer ${selectedId===layer.id?'active':''}`} style={{left:`${layer.x}%`,top:`${layer.y}%`}} onPointerDown={event=>{event.currentTarget.setPointerCapture(event.pointerId);setSelectedId(layer.id);}} onPointerMove={event=>{if(event.buttons===1)moveLayer(event,layer.id);}} onKeyDown={event=>{if(event.key==='Delete'||event.key==='Backspace')removeLayer(layer.id);}}>{layer.kind==='gif'?<img src={layer.url} alt="Animated GIF sticker"/>:<span>{layer.value}</span>}</div>)}
      <span className="studio-preview-tag">LIVE PHOTO PREVIEW</span>
    </div>
    <div className="studio-toolrail photo-studio-rail"><button type="button" className="selected"><Smile size={18}/><span>Stickers</span></button><button type="button" onClick={()=>document.getElementById('poppit-gif-picker')?.click()}><Film size={18}/><span>GIFs</span></button><button type="button" onClick={()=>document.getElementById('poppit-music-picker')?.click()}><Music2 size={18}/><span>Music</span></button><button type="button" onClick={()=>document.getElementById('poppit-photo-text')?.focus()}><Type size={18}/><span>Text</span></button></div>
    <div className="studio-timeline-panel photo-studio-tools">
      <div className="studio-timeline-heading"><strong>Add emoji & decorative stickers</strong><span>{layers.length} layers</span></div>
      <div className="photo-emoji-grid">{EMOJIS.map(emoji=><button key={emoji} type="button" onClick={()=>addEmoji(emoji)} aria-label={`Add ${emoji} sticker`}>{emoji}</button>)}</div>
      <label className="studio-audio-pick photo-gif-picker">Add GIF stickers (up to 5)<input id="poppit-gif-picker" type="file" accept="image/gif,.gif" multiple onChange={event=>{addGifs(event.target.files);event.target.value='';}}/></label>
      {layers.length>0&&<div className="photo-layer-list">{layers.map(layer=><div key={layer.id}><span>{layer.kind==='gif'?'GIF':layer.value} · {layer.kind==='gif'?layer.value:'Emoji'}</span><button type="button" onClick={()=>removeLayer(layer.id)} aria-label="Remove sticker"><X size={14}/></button></div>)}</div>}
      <div className="studio-text-tools"><label>Text on screen<textarea id="poppit-photo-text" value={text} onChange={event=>setText(event.target.value.slice(0,120))} maxLength={120} placeholder="Type words to show on your photo…"/></label><div className="studio-text-options"><label>Text colour<input type="color" value={textColor} onChange={event=>setTextColor(event.target.value)}/></label><label>Text position<select value={textPosition} onChange={event=>setTextPosition(event.target.value as 'top'|'middle'|'bottom')}><option value="top">Top</option><option value="middle">Middle</option><option value="bottom">Bottom</option></select></label></div><small>Drag stickers around the preview. Emoji stickers are included in the image; GIF stickers stay animated in the video export.</small></div>
    </div>
    <div className="studio-timeline-panel photo-studio-tools">
      <div className="studio-timeline-heading"><strong>Choose music & control volume</strong><span>{music?'Selected':'Optional'}</span></div>
      <div className="studio-sound-tool studio-sound-library"><Music2 size={20}/><div><strong>{music?music.name:'Add music from your device'}</strong><small>{music?'Music will play through the 8-second photo video.':'MP3, M4A, WAV, AAC or OGG · 25 MB max.'}</small></div><label className="studio-audio-pick">{music?'Change music':'Choose music'}<input id="poppit-music-picker" type="file" accept="audio/*,.mp3,.m4a,.wav,.aac,.ogg" onChange={event=>{const chosen=event.target.files?.[0];if(chosen&&chosen.size>MAX_AUDIO_BYTES)setError('Music files must be 25 MB or smaller.');else if(chosen){setMusic(chosen);setError('');setPreviewPlaying(false);}event.target.value='';}}/></label>{music&&<button type="button" onClick={()=>{setMusic(null);setPreviewPlaying(false);}}>Remove</button>}</div>
      {music&&<><label className="studio-volume-control"><span>Music volume</span><input type="range" min="0" max="1" step=".05" value={volume} onChange={event=>setVolume(Number(event.target.value))}/><small>{Math.round(volume*100)}%</small></label><audio ref={audioRef} src={musicUrl} onEnded={()=>setPreviewPlaying(false)} /><button type="button" className="video-sound-toggle" onClick={()=>setPreviewPlaying(value=>!value)}><Volume2 size={15}/>{previewPlaying?'Pause music preview':'Preview music'}</button></>}
    </div>
    <div className="studio-bottom"><div className="studio-caption-preview"><strong>Caption preview</strong><p>{caption.trim()||'Your photo description will appear here…'}</p><small>{caption.length}/2,200 characters · This description appears with your published post.</small></div><div className="studio-bottom-copy"><strong>Preview your complete post</strong><small>{music||layers.some(layer=>layer.kind==='gif')?'Music or animated GIFs will export as an 8-second MP4, with the photo held still.':'Your photo and emoji stickers will export as an edited image.'}</small></div><button type="button" className="studio-render-button" onClick={exportPhoto} disabled={busy}><ImageIcon size={17}/>{busy?'Exporting…':music||layers.some(layer=>layer.kind==='gif')?'Export photo video':'Apply stickers & export photo'}</button>{busy&&<p className="studio-progress" role="status">{progress||'Rendering your post. Keep POPPIT open.'}</p>}{error&&<p className="studio-error" role="alert">{error}</p>}<small className="studio-limit-note">Photo: 100 MB max · Music: 25 MB max · Up to 5 animated GIFs · Photo video duration: 8 seconds · Caption: 2,200 characters.</small></div>
  </section>;
}
