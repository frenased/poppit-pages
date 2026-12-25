import { useEffect, useState } from 'react';
import { Check, Image as ImageIcon, Type } from 'lucide-react';

const MAX_IMAGE_BYTES = 100 * 1024 * 1024;

export default function PhotoStudio({ file, caption, onExport }: {
  file: File;
  caption: string;
  onExport: (file: File) => void;
}) {
  const [previewUrl, setPreviewUrl] = useState('');
  const [overlayText, setOverlayText] = useState('');
  const [overlayColor, setOverlayColor] = useState('#ffffff');
  const [position, setPosition] = useState<'top' | 'middle' | 'bottom'>('middle');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    setError('');
    return () => URL.revokeObjectURL(url);
  }, [file]);

  async function exportPhoto() {
    if (busy) return;
    if (file.size > MAX_IMAGE_BYTES) {
      setError('This photo exceeds POPPIT’s 100 MB limit. Choose a smaller image.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const image = new Image();
      image.src = previewUrl;
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error('Could not open this photo. Please choose another image.'));
      });
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 4096 / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Photo editing is not available in this browser.');
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);

      if (overlayText.trim()) {
        const fontSize = Math.max(24, Math.round(canvas.width * 0.065));
        ctx.font = `800 ${fontSize}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const words = overlayText.trim().split(/\s+/);
        const lines: string[] = [];
        let line = '';
        for (const word of words) {
          const candidate = line ? `${line} ${word}` : word;
          if (ctx.measureText(candidate).width > canvas.width * 0.82 && line) {
            lines.push(line);
            line = word;
          } else line = candidate;
        }
        if (line) lines.push(line);
        const lineHeight = fontSize * 1.2;
        const centerY = position === 'top' ? canvas.height * 0.18 : position === 'bottom' ? canvas.height * 0.82 : canvas.height * 0.5;
        ctx.lineJoin = 'round';
        ctx.lineWidth = Math.max(4, fontSize * 0.12);
        ctx.strokeStyle = 'rgba(0,0,0,.8)';
        ctx.fillStyle = overlayColor;
        lines.forEach((text, index) => {
          const y = centerY + (index - (lines.length - 1) / 2) * lineHeight;
          ctx.strokeText(text, canvas.width / 2, y, canvas.width * 0.86);
          ctx.fillText(text, canvas.width / 2, y, canvas.width * 0.86);
        });
      }

      const output = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Could not export this photo.')), 'image/jpeg', 0.92);
      });
      const exported = new File([output], 'poppit-edited-photo.jpg', { type: 'image/jpeg', lastModified: Date.now() });
      if (exported.size > MAX_IMAGE_BYTES) throw new Error('The edited photo is larger than POPPIT’s 100 MB limit.');
      onExport(exported);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Photo export failed. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="poppit-studio photo-studio" aria-label="POPPIT photo editor">
      <header className="studio-topbar">
        <div className="studio-brand"><span className="studio-brand-mark">P.</span><span><strong>POPPIT Studio</strong><small>Make your photo yours</small></span></div>
        <span className="studio-step">EDIT PHOTO</span>
        <button type="button" className="studio-export-top" onClick={exportPhoto} disabled={busy}>
          {busy ? 'Exporting…' : 'Next'} <Check size={16} />
        </button>
      </header>
      <div className="studio-preview-stage photo-studio-stage">
        {previewUrl && <img className="studio-photo-preview" src={previewUrl} alt="Photo post preview" />}
        {overlayText.trim() && <div className={`studio-text-overlay studio-text-${position}`} style={{ color: overlayColor }}>{overlayText}</div>}
        <span className="studio-preview-tag">PHOTO PREVIEW</span>
      </div>
      <div className="studio-toolrail photo-studio-rail">
        <span><ImageIcon size={18} /> Photo</span>
        <span><Type size={18} /> Text overlay</span>
      </div>
      <div className="studio-timeline-panel photo-studio-tools">
        <div className="studio-timeline-heading"><strong>Add text to your photo</strong><span>{overlayText.length}/120</span></div>
        <div className="studio-text-tools">
          <label>Text on screen<textarea value={overlayText} onChange={event => setOverlayText(event.target.value.slice(0, 120))} maxLength={120} placeholder="Type words to show on your photo…" /></label>
          <div className="studio-text-options">
            <label>Text colour<input aria-label="Text colour" type="color" value={overlayColor} onChange={event => setOverlayColor(event.target.value)} /></label>
            <label>Position<select value={position} onChange={event => setPosition(event.target.value as 'top' | 'middle' | 'bottom')}><option value="top">Top</option><option value="middle">Middle</option><option value="bottom">Bottom</option></select></label>
          </div>
          <small>Text appears in this preview and is included in the exported photo.</small>
        </div>
      </div>
      <div className="studio-bottom">
        <div className="studio-caption-preview"><strong>Caption preview</strong><p>{caption.trim() || 'Your photo description will appear here…'}</p><small>{caption.length}/2,200 characters · This description appears with your published photo.</small></div>
        <div className="studio-bottom-copy"><strong>Ready to make your photo post?</strong><small>Add on-screen text, check your description and export before publishing.</small></div>
        <button type="button" className="studio-render-button" onClick={exportPhoto} disabled={busy}>
          <ImageIcon size={17} /> {busy ? 'Exporting photo…' : 'Apply text & export photo'}
        </button>
        {error && <p className="studio-error" role="alert">{error}</p>}
        <small className="studio-limit-note">JPG export · Maximum source photo: 100 MB · Caption: 2,200 characters · On-screen text: 120 characters.</small>
      </div>
    </section>
  );
}
