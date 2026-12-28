import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Clock3, Plus, Send, Trash2, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { packStickerContent, unpackStickerContent, StickerDisplay, StickerPicker } from './Stickers';

type StoryProfile = { username: string; display_name: string; avatar_url: string | null };
type Story = {
  id: string;
  user_id: string;
  content: string;
  audience: 'public' | 'followers';
  created_at: string;
  expires_at: string;
  profiles: StoryProfile | null;
};
type StoryOwner = StoryProfile & { id: string; is_private: boolean };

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
  const [audience, setAudience] = useState<'public' | 'followers'>(profile?.is_private ? 'followers' : 'public');
  const [creating, setCreating] = useState(false);
  const [loading, setLoading] = useState(true);
  const [errorText, setErrorText] = useState('');
  const [composerOpen, setComposerOpen] = useState(false);
  const [activeStory, setActiveStory] = useState<Story | null>(null);

  const loadStories = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('stories')
      .select('id,user_id,content,audience,created_at,expires_at,profiles!stories_user_id_fkey(username,display_name,avatar_url)')
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false })
      .limit(60);
    if (error) {
      setErrorText('Stories could not be loaded right now. Please refresh and try again.');
      setStories([]);
    } else {
      setErrorText('');
      setStories((data || []) as unknown as Story[]);
    }
    setLoading(false);
  }, []);

  useEffect(() => { void loadStories(); }, [loadStories]);

  // Remove stories from every open Story surface as soon as their 24-hour
  // lifetime ends, even if the viewer has been left open in the foreground.
  useEffect(() => {
    const expiryCheck = window.setInterval(() => {
      const now = Date.now();
      setStories(current => current.filter(story => new Date(story.expires_at).getTime() > now));
      setActiveStory(current => (
        current && new Date(current.expires_at).getTime() <= now ? null : current
      ));
    }, 15000);
    return () => window.clearInterval(expiryCheck);
  }, []);

  function openStory(story: Story) {
    if (new Date(story.expires_at).getTime() <= Date.now()) {
      setStories(current => current.filter(item => item.id !== story.id));
      setActiveStory(null);
      return;
    }
    setActiveStory(story);
  }

  async function createStory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const content = draft.trim();
    if ((!content && storyStickers.length === 0) || content.length > 500 || !profile) return;
    setCreating(true);
    setErrorText('');
    const { error } = await supabase.from('stories').insert({
      user_id: userId,
      content: packStickerContent(content, storyStickers),
      audience: profile.is_private ? 'followers' : audience,
    });
    if (error) {
      setErrorText('Your story could not be published. Please try again.');
    } else {
      setDraft('');
      setStoryStickers([]);
      setComposerOpen(false);
      await loadStories();
    }
    setCreating(false);
  }

  async function deleteStory(story: Story) {
    if (story.user_id !== userId) return;
    const { error } = await supabase.from('stories').delete().eq('id', story.id);
    if (error) {
      setErrorText('That story could not be deleted. Please try again.');
      return;
    }
    setActiveStory(null);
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
          <button className="story-person" type="button" key={story.id} onClick={() => setActiveStory(story)}>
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
        <div className="story-modal-backdrop" role="presentation" onClick={() => setComposerOpen(false)}>
          <section className="story-composer-modal" role="dialog" aria-modal="true" aria-labelledby="story-compose-title" onClick={event => event.stopPropagation()}>
            <div className="story-modal-heading">
              <div><span className="eyebrow blue">A QUICK MOMENT</span><h2 id="story-compose-title">Add to your story</h2></div>
              <button className="icon-button" type="button" onClick={() => setComposerOpen(false)} aria-label="Close story composer"><X size={18} /></button>
            </div>
            <form onSubmit={createStory}>
              <textarea value={draft} onChange={event => setDraft(event.target.value)} placeholder="What would you like people to know?" maxLength={500} rows={5} autoFocus />
              <StickerPicker selected={storyStickers} onChange={setStoryStickers} label="Stickers for your story" />
              <div className="story-compose-meta"><span>{draft.length}/500</span><span>Expires automatically after 24 hours</span></div>
              {profile && !profile.is_private && (
                <label className="story-audience">Who can see this?
                  <select value={audience} onChange={event => setAudience(event.target.value as 'public' | 'followers')}>
                    <option value="public">Everyone on POPPIT</option>
                    <option value="followers">Followers only</option>
                  </select>
                </label>
              )}
              {profile?.is_private && <p className="story-private-note">Your account is private, so this story is shared with approved followers only.</p>}
              <button className="primary-btn full-btn" type="submit" disabled={creating || (!draft.trim() && storyStickers.length === 0)}>
                <Send size={16} /> {creating ? 'Publishing…' : 'Share story'}
              </button>
            </form>
          </section>
        </div>
      )}

      {activeStory && new Date(activeStory.expires_at).getTime() > Date.now() && (
        <div className="story-modal-backdrop" role="presentation" onClick={() => setActiveStory(null)}>
          <section className="story-viewer" role="dialog" aria-modal="true" aria-label="Story" onClick={event => event.stopPropagation()}>
            <div className="story-viewer-top">
              <div className="story-viewer-author">
                {activeStory.user_id === userId && profile
                  ? <StoryAvatar profile={profile} />
                  : activeStory.profiles
                    ? <StoryAvatar profile={activeStory.profiles} />
                    : null}
                <div><strong>@{activeStory.profiles?.username || profile?.username || 'member'}</strong><small><Clock3 size={12} /> {timeLeft(activeStory.expires_at)}</small></div>
              </div>
              <div className="story-viewer-actions">
                {activeStory.user_id === userId && <button className="icon-button" type="button" onClick={() => void deleteStory(activeStory)} aria-label="Delete your story"><Trash2 size={17} /></button>}
                <button className="icon-button" type="button" onClick={() => setActiveStory(null)} aria-label="Close story"><X size={18} /></button>
              </div>
            </div>
            <div className="story-viewer-content">{unpackStickerContent(activeStory.content).text}<StickerDisplay ids={unpackStickerContent(activeStory.content).ids} /></div>
            <p className="story-viewer-footer">Shared on POPPIT · Automatically expires after 24 hours</p>
          </section>
        </div>
      )}
    </>
  );
}
