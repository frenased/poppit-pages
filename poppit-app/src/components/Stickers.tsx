import { Sparkles } from 'lucide-react';

export const STICKERS = [
  { id: 'sparkle', art: '✨', label: 'Sparkle' },
  { id: 'heart', art: '💖', label: 'Love' },
  { id: 'laugh', art: '😂', label: 'LOL' },
  { id: 'party', art: '🎉', label: 'Party' },
  { id: 'star', art: '🌟', label: 'Star' },
  { id: 'fire', art: '🔥', label: 'Fire' },
  { id: 'crown', art: '👑', label: 'Icon' },
  { id: 'flower', art: '🌸', label: 'Bloom' },
  { id: 'cool', art: '😎', label: 'Cool' },
  { id: 'wow', art: '🤩', label: 'Wow' },
  { id: 'clap', art: '👏', label: 'Clap' },
  { id: 'hug', art: '🫶', label: 'Hugs' },
] as const;

const MARKER = /\n?⟦POPPIT_STICKERS:([a-z,]+)⟧$/;

export function packStickerContent(text: string, stickerIds: string[]) {
  const clean = text.trim();
  const valid = stickerIds.filter(id => STICKERS.some(sticker => sticker.id === id));
  return valid.length ? clean + (clean ? '\n' : '') + '⟦POPPIT_STICKERS:' + valid.join(',') + '⟧' : clean;
}

export function unpackStickerContent(value: string) {
  const match = value.match(MARKER);
  const text = match ? value.slice(0, match.index).trimEnd() : value;
  const ids = match ? match[1].split(',').filter(id => STICKERS.some(sticker => sticker.id === id)) : [];
  return { text, ids };
}

export function StickerDisplay({ ids }: { ids: string[] }) {
  const chosen = ids.map(id => STICKERS.find(sticker => sticker.id === id)).filter(Boolean);
  if (!chosen.length) return null;
  return (
    <div className="sticker-display" aria-label="Attached stickers">
      {chosen.map(sticker => sticker && (
        <span className="sticker-art" key={sticker.id} title={sticker.label}>
          <span>{sticker.art}</span>
          <small>{sticker.label}</small>
        </span>
      ))}
    </div>
  );
}

export function StickerPicker({ selected, onChange, label = 'Add stickers' }: {
  selected: string[];
  onChange: (next: string[]) => void;
  label?: string;
}) {
  const toggle = (id: string) => {
    onChange(selected.includes(id) ? selected.filter(item => item !== id) : selected.length < 4 ? [...selected, id] : selected);
  };
  return (
    <div className="sticker-picker">
      <div className="sticker-picker-title"><Sparkles size={15} /> {label} <small>{selected.length}/4</small></div>
      <div className="sticker-picker-grid">
        {STICKERS.map(sticker => (
          <button
            type="button"
            key={sticker.id}
            className={selected.includes(sticker.id) ? 'sticker-choice selected' : 'sticker-choice'}
            aria-pressed={selected.includes(sticker.id)}
            onClick={() => toggle(sticker.id)}
          >
            <span>{sticker.art}</span>
            <small>{sticker.label}</small>
          </button>
        ))}
      </div>
    </div>
  );
}
