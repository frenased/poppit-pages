import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Clock3, Plus, Send, Trash2, X, ChevronLeft, ChevronRight, ImagePlus, Video } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { api } from '../lib/poppit-api';
import { packStickerContent, unpackStickerContent, StickerDisplay, StickerPicker } from './Stickers';

type StoryProfile = { username: string; display_name: string; avatar_url: string | null };
type Story = {
  id: string;
  user_id: string;
  content: string;
  audience: 'public' | 'followers';
  created_at: string;
  expires_at: string;
  media_path: string | null;
  media_type: 'image' | 'video' | null;
  signedUrl?: string;
  profiles: StoryProfile | null;
};
type StoryOwner = StoryProfile & { id: string; is_private: boolean };
const STORY_MAX_BYTES = 100 * 1024 * 1024;
const STORY_MEDIA_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime'];

function StoryAvatar({ profile }: { profile: StoryProfile }) {
  const label = (profile.display_name || profile.username || 'P').trim().slice(0, 1).toUpperCase();
  return profile.avatar_url
    ? <img className="story-avatar" src={profile.avatar_url} alt={profile.display_name || profile.username} />
    : <span className="story-avatar story-avatar-fallback">{label}</span>;
}

export default function StoriesStrip({ profile, userId }: { profile: StoryOwner | null; userId: string }) {
  const [stories, setStories] = useState<Story[]>([]);
  const [draft, setDraft] = useState('');
  const [storyStickers, setStoryStickers] = useState<string[]>([]);
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [mediaPreview, setMediaPreview] = useState('');
  const [audience, setAudience] = useState<'public' | 'followers'>(profile?.is_private ? 'followers' : 'public');
  const [creating, setCreating] = useState(false);
  const [loading, setLoading] = useState(true);
  const [errorText, setErrorText] = useState('');
  const [composerOpen, setComposerOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);

  const loadStories = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('stories')
      .select('id,user_id,content,audience,created_at,expires_at,media_path,media_type,profiles!stories_user_id_fkey(username,display_name,avatar_url)')
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: true })
      .limit(60);
    if (error) {
      setErrorText('Stories could not be loaded right now. Please refresh and try again.');
      setStories([]);
    } else {
      const rows = (data || []) as unknown as Story[];
      const hydrated = await Promise.all(rows.map(async story => {
        if (!story.media_path) return story;
        try {
          const result = await api.post<{ url?: string }>('/api/media/download-url', { path: story.media_path });
          return { ...story, signedUrl: result.data?.url };
        } catch {
          return { ...story, signedUrl: undefined };
        }
      }));
      setErrorText('');
      setStories(hydrated);
    }
    setLoading(false);
  }, []);

  useEffect(() => { void loadStories(); }, [loadStories]);

  useEffect(() => {
    if (!mediaFile) { setMediaPreview(''); return; }
    const url = URL.createObjectURL(mediaFile);
    setMediaPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [mediaFile]);

  const activeStory = activeIndex >= 0 ? stories[activeIndex] : null;

  useEffect(() => {
    const expiryCheck = window.setInterval(() => {
      const now = Date.now();
      setStories(current => current.filter(story => new Date(story.expires_at).getTime() > now));
      if (activeStory && new Date(activeStory.expires_at).getTime() <= now) setActiveIndex(-1);
    }, 15000);
    return () => window.clearInterval(expiryCheck);
  }, [activeStory?.id, activeStory?.expires_at]);

  const goNext = useCallback(() => {
    setActiveIndex(current => current >= 0 && current < stories.length - 1 ? current + 1 : -1);
    setProgress(0);
    setPaused(false);
  }, [stories.length]);
  const goPrevious = useCallback(() => {
    setActiveIndex(current => Math.max(0, current - 1));
    setProgress(0);
    setPaused(false);
  }, []);

  useEffect(() => {
    if (!activeStory || activeStory.media_type === 'video' || paused) return;
    setProgress(0);
    const started = Date.now();
    const timer = window.setInterval(() => {
      const value = Math.min(100, ((Date.now() - started) / 5500) * 100);
      setProgress(value);
      if (value >= 100) goNext();
    }, 50);
    return () => window.clearInterval(timer);
  }, [activeStory?.id, activeStory?.media_type, paused, goNext]);

  useEffect(() => {
    if (!activeStory) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'ArrowRight') goNext();
      if (event.key === 'ArrowLeft') goPrevious();
      if (event.key === 'Escape') setActiveIndex(-1);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeStory, goNext, goPrevious]);

  function openStory(story: Story) {
    if (new Date(story.expires_at).getTime() <= Date.now()) {
      setStories(current => current.filter(item => item.id !== story.id));
      return;
    }
    setActiveIndex(stories.findIndex(item => item.id === story.id));
    setProgress(0);
    setPaused(false);
  }

  async function createStory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if ((!text && storyStickers.length === 0 && !mediaFile) || text.length > 500 || !profile) return;
    if (mediaFile && (!STORY_MEDIA_TYPES.includes(mediaFile.type) || mediaFile.size > STORY_MAX_BYTES)) {
      setErrorText('Choose a JPG, PNG, WebP, MP4, WebM or MOV file up to 100 MB.');
      return;
    }
    setCreating(true);
    setErrorText('');
    let uploadedPath: string | null = null;
    try {
      if (mediaFile) {
        const safeName = mediaFile.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80) || 'story-media';
        uploadedPath = `${userId}/stories/${crypto.randomUUID()}-${safeName}`;
        const signed = await api.post<{ uploadUrl?: string; headers?: Record<string, string> }>('/api/media/upload-url', {
          path: uploadedPath, contentType: mediaFile.type, size: mediaFile.size,
        });
        const uploadUrl = signed.data?.uploadUrl;
        if (!uploadUrl) throw new Error('Backblaze did not return a Story upload URL.');
        const uploaded = await fetch(uploadUrl, {
          method: 'PUT',
          headers: signed.data?.headers || { 'Content-Type': mediaFile.type },
          body: mediaFile,
        });
        if (!uploaded.ok) throw new Error('Backblaze could not finish uploading your Story. Please try again.');
      }
      const { error } = await supabase.from('stories').insert({
        user_id: userId,
        content: packStickerContent(text, storyStickers),
        audience: profile.is_private ? 'followers' : audience,
        media_path: uploadedPath,
        media_type: mediaFile ? (mediaFile.type.startsWith('video/') ? 'video' : 'image') : null,
      });
      if (error) throw new Error(error.message);
      setDraft('');
      setStoryStickers([]);
      setMediaFile(null);
      setComposerOpen(false);
      await loadStories();
    } catch (cause) {
      if (uploadedPath) {
        try { await api.post('/api/media/delete', { path: uploadedPath }); } catch { /* orphan cleanup can be retried by maintenance */ }
      }
      setErrorText(cause instanceof Error ? cause.message : 'Your Story could not be published. Please try again.');
    } finally {
      setCreating(false);
    }
  }

  async function deleteStory(story: Story) {
    if (story.user_id !== userId) return;
    const { error } = await supabase.from('stories').delete().eq('id', story.id);
    if (error) {
      setErrorText('That Story could not be deleted. Please try again.');
      return;
    }
    if (story.media_path) {
      try { await api.post('/api/media/delete', { path: story.media_path }); } catch { /* database row is removed; storage cleanup can be retried */ }
    }
    setActiveIndex(-1);
    await loadStories();
  }

  function timeLeft(expiresAt: string) {
    const hours = Math.max(0, Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 3600000));
    return hours <= 1 ? 'Less than an hour left' : String(hours) + ' hours left';
  }

  return (
    <>
      <section className="stories-strip" aria-label="Stories">
        <button className="story-own" type="button" onClick={() => setComposerOpen(true)} aria-label="Create a story">
          <span className="story-ring own-ring">
            {profile ? <StoryAvatar profile={profile} /> : <span className="story-avatar story-avatar-fallback">P</span>}
            <span className="story-add"><Plus size={14} /></span>
          </span>
          <small>Your story</small>
        </button>
        {stories.filter(story => story.user_id !== userId).map(story => (
          <button className="story-person" type="button" key={story.id} onClick={() => openStory(story)}>
            <span className="story-ring story-ring-active">
              {story.profiles ? <StoryAvatar profile={story.profiles} /> : <span className="story-avatar story-avatar-fallback">P</span>}
            </span>
            <small>@{story.profiles?.username || 'member'}</small>
          </button>
        ))}
        {stories.filter(story => story.user_id === userId).map(story => (
          <button className="story-person" type="button" key={story.id} onClick={() => openStory(story)}>
            <span className="story-ring story-ring-own">
              {profile ? <StoryAvatar profile={profile} /> : <span className="story-avatar story-avatar-fallback">P</span>}
            </span>
            <small>Your update</small>
          </button>
        ))}
        {!loading && stories.length === 0 && <p className="story-empty-hint">Share a quick update. Stories disappear after 24 hours.</p>}
      </section>

      {errorText && <p className="story-error" role="alert">{errorText}</p>}

      {composerOpen && (
        <div className="story-modal-backdrop" role="presentation" onClick={() => !creating && setComposerOpen(false)}>
          <section className="story-composer-modal" role="dialog" aria-modal="true" aria-labelledby="story-compose-title" onClick={event => event.stopPropagation()}>
            <div className="story-modal-heading">
              <div><span className="eyebrow blue">A QUICK MOMENT</span><h2 id="story-compose-title">Add to your Story</h2></div>
              <button className="icon-button" type="button" onClick={() => setComposerOpen(false)} aria-label="Close Story composer"><X size={18} /></button>
            </div>
            <form onSubmit={createStory}>
              <label className="story-media-pick">
                {mediaFile?.type.startsWith('video/') ? <Video size={18}/> : <ImagePlus size={18}/>}
                <span>{mediaFile ? mediaFile.name : 'Add a photo or video'}</span>
                <input type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime" onChange={event => { setMediaFile(event.target.files?.[0] || null); event.target.value=''; }} />
              </label>
              {mediaFile && <div className="story-upload-preview">{mediaFile.type.startsWith('video/') ? <video src={mediaPreview} controls playsInline /> : <img src={mediaPreview} alt="Story preview" />}</div>}
              <textarea value={draft} onChange={event => setDraft(event.target.value)} placeholder="Add a caption…" maxLength={500} rows={3} />
              <StickerPicker selected={storyStickers} onChange={setStoryStickers} label="Stickers for your Story" />
              <div className="story-compose-meta"><span>{draft.length}/500</span><span>Expires automatically after 24 hours</span></div>
              {profile && !profile.is_private && (
                <label className="story-audience">Who can see this?
                  <select value={audience} onChange={event => setAudience(event.target.value as 'public' | 'followers')}>
                    <option value="public">Everyone on POPPIT</option>
                    <option value="followers">Followers only</option>
                  </select>
                </label>
              )}
              {profile?.is_private && <p className="story-private-note">Your account is private, so this Story is shared with approved followers only.</p>}
              <button className="primary-btn full-btn" type="submit" disabled={creating || (!draft.trim() && storyStickers.length === 0 && !mediaFile)}>
                <Send size={16} /> {creating ? 'Publishing…' : 'Share Story'}
              </button>
            </form>
          </section>
        </div>
      )}

      {activeStory && new Date(activeStory.expires_at).getTime() > Date.now() && (
        <div className="story-fullscreen-backdrop" role="presentation" onClick={() => setActiveIndex(-1)}>
          <section className="story-fullscreen" role="dialog" aria-modal="true" aria-label="Story viewer" onClick={event => event.stopPropagation()}>
            <div className="story-progress-track"><span style={{width: `${progress}%`}} /></div>
            <header className="story-fullscreen-header">
              <div className="story-viewer-author">
                {activeStory.user_id === userId && profile ? <StoryAvatar profile={profile}/> : activeStory.profiles ? <StoryAvatar profile={activeStory.profiles}/> : null}
                <div><strong>@{activeStory.profiles?.username || profile?.username || 'member'}</strong><small><Clock3 size={12}/> {timeLeft(activeStory.expires_at)}</small></div>
              </div>
              <div className="story-viewer-actions">
                {activeStory.user_id === userId && <button className="icon-button" type="button" onClick={() => void deleteStory(activeStory)} aria-label="Delete your Story"><Trash2 size={17}/></button>}
                <button className="icon-button" type="button" onClick={() => setActiveIndex(-1)} aria-label="Close Story"><X size={18}/></button>
              </div>
            </header>
            <button className="story-nav-hit story-nav-left" type="button" onClick={goPrevious} aria-label="Previous Story"><ChevronLeft size={22}/></button>
            <div className="story-fullscreen-media">
              {activeStory.media_type === 'video' && activeStory.signedUrl
                ? <video src={activeStory.signedUrl} autoPlay playsInline controls onTimeUpdate={event => { const video=event.currentTarget; if(video.duration) setProgress(video.currentTime/video.duration*100); }} onEnded={goNext} onPause={() => setPaused(true)} onPlay={() => setPaused(false)} />
                : activeStory.media_type === 'image' && activeStory.signedUrl
                  ? <img src={activeStory.signedUrl} alt="Story" />
                  : null}
              <div className="story-fullscreen-copy">{unpackStickerContent(activeStory.content).text}<StickerDisplay ids={unpackStickerContent(activeStory.content).ids}/></div>
              {activeStory.media_path && !activeStory.signedUrl && <p className="story-media-error">This Story's media is temporarily unavailable.</p>}
            </div>
            <button className="story-nav-hit story-nav-right" type="button" onClick={goNext} aria-label="Next Story"><ChevronRight size={22}/></button>
            <footer className="story-fullscreen-footer">POPPIT Stories · Automatically expires after 24 hours</footer>
          </section>
        </div>
      )}
    </>
  );
}
