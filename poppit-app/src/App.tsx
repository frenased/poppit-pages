import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import {
  Bell,
  Bookmark,
  Camera,
  Check,
  ChevronRight,
  Compass,
  Globe2,
  Languages,
  Heart,
  Home,
  ImagePlus,
  LockKeyhole,
  LogOut,
  Menu,
  MessageCircle,
  MoreHorizontal,
  Plus,
  Search,
  Send,
  Settings2,
  ShieldAlert,
  Sparkles,
  UserRound,
  Users,
  Volume2,
  VolumeX,
  Video,
  X,
} from 'lucide-react';
import { api } from './lib/poppit-api';
import * as tus from 'tus-js-client';
import { supabase } from './lib/supabase';
import StoriesStrip from './components/StoriesStrip';
import { packStickerContent, unpackStickerContent, StickerDisplay, StickerPicker } from './components/Stickers';

type Profile = {
  id: string;
  username: string;
  display_name: string;
  bio: string;
  avatar_url: string | null;
  is_private: boolean;
};
type CommentItem = {
  id: string;
  body: string;
  user_id: string;
  profiles: { username: string; display_name: string } | null;
};
type MediaItem = {
  id: string;
  storage_path: string;
  media_type: 'image' | 'video';
  storage_provider?: 'supabase' | 'r2' | 'b2';
  storage_bucket?: string;
  signedUrl?: string;
};
type PostItem = {
  id: string;
  user_id: string;
  caption: string;
  post_type: 'text' | 'photo' | 'video';
  visibility: 'public' | 'followers';
  created_at: string;
  profiles: Profile;
  post_media: MediaItem[];
  likeCount: number;
  commentCount: number;
  liked: boolean;
  saved: boolean;
  comments: CommentItem[];
};
type Tab =
  | 'home'
  | 'discover'
  | 'create'
  | 'inbox'
  | 'notifications'
  | 'saved'
  | 'profile';

const POPPIT_VIDEO_UPLOAD_LIMIT = 100 * 1024 * 1024;
const POPPIT_VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'] as const;

function getVideoContentType(file: File): string | null {
  const extension = file.name.toLowerCase().split('.').pop();
  const byExtension: Record<string, string> = {
    mp4: 'video/mp4',
    webm: 'video/webm',
    mov: 'video/quicktime',
  };
  const detected = POPPIT_VIDEO_TYPES.includes(file.type as (typeof POPPIT_VIDEO_TYPES)[number])
    ? file.type
    : byExtension[extension || ''];
  return detected || null;
}

function uploadVideoResumably(
  file: File,
  objectPath: string,
  accessToken: string,
  contentType: string,
  onProgress: (percentage: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const upload = new tus.Upload(file, {
      endpoint: 'https://yhqzauztfqwohjdyydzm.storage.supabase.co/storage/v1/upload/resumable',
      retryDelays: [0, 3000, 5000, 10000, 20000],
      headers: {
        authorization: `Bearer ${accessToken}`,
      },
      uploadDataDuringCreation: true,
      removeFingerprintOnSuccess: true,
      chunkSize: 6 * 1024 * 1024,
      fingerprint: () => Promise.resolve(
        `poppit-media:${objectPath}:${file.name}:${file.size}:${file.lastModified}`
      ),
      metadata: {
        bucketName: 'poppit-media',
        objectName: objectPath,
        contentType,
        cacheControl: '3600',
      },
      onError: error => reject(
        new Error(error.message || 'The video upload could not be completed.')
      ),
      onProgress: (bytesUploaded, bytesTotal) => {
        if (bytesTotal > 0) {
          onProgress(Math.min(100, Math.round((bytesUploaded / bytesTotal) * 100)));
        }
      },
      onSuccess: () => resolve(),
    });

    void upload.findPreviousUploads()
      .then(previousUploads => {
        if (previousUploads.length > 0) {
          upload.resumeFromPreviousUpload(previousUploads[0]);
        }
        upload.start();
      })
      .catch(reject);
  });
}

function Avatar({
  profile,
  size = 'md',
}: {
  profile?: Partial<Profile> | null;
  size?: 'sm' | 'md' | 'lg';
}) {
  const label = (profile?.display_name || profile?.username || 'P')
    .trim()
    .slice(0, 1)
    .toUpperCase();
  return profile?.avatar_url ? (
    <img
      className={`avatar avatar-${size}`}
      src={profile.avatar_url}
      alt={profile.display_name || profile.username || 'Profile'}
    />
  ) : (
    <div className={`avatar avatar-${size} avatar-fallback`}>{label}</div>
  );
}

function BrandMark() {
  return (
    <div className="brand-mark" aria-label="POPPIT">
      P<span>.</span>
    </div>
  );
}

function timeAgo(value: string) {
  const seconds = Math.max(
    1,
    Math.floor((Date.now() - new Date(value).getTime()) / 1000)
  );
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
}

function AuthScreen() {
  const [mode, setMode] = useState<'login' | 'signup'>('signup');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorText, setErrorText] = useState('');
  const [notice, setNotice] = useState('');

  async function signInWithGoogle() {
    setErrorText('');
    setNotice('');
    if (mode === 'signup' && !ageConfirmed) {
      setErrorText('Please confirm that you are at least 13 years old.');
      return;
    }
    setBusy(true);
    const result = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin },
    });
    if (result.error) {
      setBusy(false);
      setErrorText(result.error.message);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorText('');
    setNotice('');
    if (mode === 'signup') {
      if (!ageConfirmed) {
        setErrorText('Please confirm that you are at least 13 years old.');
        return;
      }
      if (!/^[a-zA-Z0-9_]{3,24}$/.test(username)) {
        setErrorText(
          'Choose a username with 3–24 letters, numbers or underscores.'
        );
        return;
      }
      if (displayName.trim().length < 2) {
        setErrorText('Add a display name with at least 2 characters.');
        return;
      }
    }
    if (password.length < 8) {
      setErrorText('Your password must contain at least 8 characters.');
      return;
    }
    setBusy(true);
    const result =
      mode === 'signup'
        ? await supabase.auth.signUp({
            email: email.trim(),
            password,
            options: {
              emailRedirectTo: window.location.origin,
              data: {
                username: username.trim(),
                display_name: displayName.trim(),
              },
            },
          })
        : await supabase.auth.signInWithPassword({
            email: email.trim(),
            password,
          });
    setBusy(false);
    if (result.error) {
      setErrorText(result.error.message);
      return;
    }
    if (mode === 'signup' && !result.data.session) {
      setNotice(
        'Check your email for the confirmation link. Your POPPIT profile will be ready after confirmation.'
      );
    }
  }

  return (
    <main className="auth-shell">
      <div className="auth-art">
        <div className="auth-orbit orbit-one" />
        <div className="auth-orbit orbit-two" />
        <div className="auth-art-copy">
          <BrandMark />
          <p className="eyebrow">A world in your pocket</p>
          <h1>
            Make your
            <br />
            <em>moment</em> matter.
          </h1>
          <p className="auth-subtitle">
            Find your people. Share your point of view. Build something worth
            following.
          </p>
          <div className="auth-proof">
            <span className="proof-dot" /> Your space. Your voice. Your rules.
          </div>
        </div>
      </div>
      <section className="auth-panel">
        <div className="auth-panel-top">
          <BrandMark />
          <span className="eyebrow">THE SOCIAL PLACE TO BE</span>
        </div>
        <div className="auth-form-wrap">
          <p className="eyebrow blue">
            {mode === 'signup' ? 'START SOMETHING' : 'WELCOME BACK'}
          </p>
          <h2>
            {mode === 'signup'
              ? 'Join the conversation.'
              : 'Good to see you again.'}
          </h2>
          <p className="muted">
            {mode === 'signup'
              ? 'Create your account and make POPPIT yours.'
              : 'Sign in to pick up where you left off.'}
          </p>
          <form onSubmit={submit} className="auth-form">
            {mode === 'signup' && (
              <>
                <label>
                  Display name
                  <input
                    value={displayName}
                    onChange={e => setDisplayName(e.target.value)}
                    placeholder="How people will know you"
                    maxLength={60}
                    required
                  />
                </label>
                <label>
                  Username
                  <input
                    value={username}
                    onChange={e => setUsername(e.target.value)}
                    placeholder="your_handle"
                    minLength={3}
                    maxLength={24}
                    pattern="[A-Za-z0-9_]{3,24}"
                    required
                  />
                </label>
              </>
            )}
            <label>
              Email address
              <input
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                required
              />
            </label>
            <label>
              Password
              <input
                type="password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="At least 8 characters"
                minLength={8}
                autoComplete={
                  mode === 'signup' ? 'new-password' : 'current-password'
                }
                required
              />
            </label>
            {mode === 'signup' && (
              <label className="check-line">
                <input
                  type="checkbox"
                  checked={ageConfirmed}
                  onChange={e => setAgeConfirmed(e.target.checked)}
                />{' '}
                <span>
                  I confirm I am at least 13 and agree to the community rules.
                </span>
              </label>
            )}
            <button
              type="button"
              className="google-btn full-btn"
              onClick={signInWithGoogle}
              disabled={busy}
            >
              <span className="google-g" aria-hidden="true">G</span>
              {busy ? 'Connecting…' : 'Continue with Google'}
            </button>
            <div className="auth-divider"><span>OR CONTINUE WITH EMAIL</span></div>
            {errorText && (
              <div className="form-alert" role="alert">
                {errorText}
              </div>
            )}
            {notice && (
              <div className="form-notice" role="status">
                {notice}
              </div>
            )}
            <button className="primary-btn full-btn" disabled={busy}>
              {busy
                ? 'Please wait…'
                : mode === 'signup'
                  ? 'Create account'
                  : 'Sign in'}{' '}
              <ChevronRight size={18} />
            </button>
          </form>
          <p className="switch-auth">
            {mode === 'signup' ? 'Already have an account?' : 'New to POPPIT?'}{' '}
            <button
              onClick={() => {
                setMode(mode === 'signup' ? 'login' : 'signup');
                setErrorText('');
                setNotice('');
              }}
            >
              {mode === 'signup' ? 'Sign in' : 'Create account'}
            </button>
          </p>
          <p className="tiny-note">
            <LockKeyhole size={13} /> New accounts start private. Change this
            any time in your profile settings.
          </p>
        </div>
      </section>
    </main>
  );
}

function PostCard({
  post,
  currentUserId,
  onLike,
  onSave,
  onComment,
  onReport,
  onOpenProfile,
}: {
  post: PostItem;
  currentUserId: string;
  onLike: (post: PostItem) => void;
  onSave: (post: PostItem) => void;
  onComment: (postId: string, body: string) => Promise<boolean>;
  onReport: (post: PostItem) => void;
  onOpenProfile: (profile: Profile) => void;
}) {
  const [comment, setComment] = useState('');
  const [commentStickers, setCommentStickers] = useState<string[]>([]);
  const [showComments, setShowComments] = useState(false);
  const [sending, setSending] = useState(false);
  async function sendComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!comment.trim() && commentStickers.length === 0) return;
    setSending(true);
    const accepted = await onComment(post.id, packStickerContent(comment, commentStickers));
    setSending(false);
    if (accepted) { setComment(''); setCommentStickers([]); }
  }
  return (
    <article className="post-card">
      <div className="post-head">
        <button
          className="identity-button"
          onClick={() => onOpenProfile(post.profiles)}
        >
          <Avatar profile={post.profiles} />
          <span>
            <strong>
              {post.profiles.display_name || post.profiles.username}
            </strong>
            <small>
              @{post.profiles.username} · {timeAgo(post.created_at)}
            </small>
          </span>
        </button>
        <button
          className="icon-button subtle"
          title="Report post"
          onClick={() => onReport(post)}
        >
          <MoreHorizontal size={20} />
        </button>
      </div>
      {post.caption && (() => { const content = unpackStickerContent(post.caption); return <><p className="post-caption">{content.text}</p><StickerDisplay ids={content.ids} /></>; })()}
      {post.post_media?.map(
        media =>
          media.signedUrl && (
            <div
              className={
                media.media_type === 'video'
                  ? 'post-media video-frame'
                  : 'post-media'
              }
              key={media.id}
            >
              {media.media_type === 'video' ? (
                <video
                  src={media.signedUrl}
                  controls
                  playsInline
                  preload="metadata"
                />
              ) : (
                <img
                  src={media.signedUrl}
                  alt="Post attachment"
                  loading="lazy"
                />
              )}
            </div>
          )
      )}
      <div className="post-actions">
        <button
          className={post.liked ? 'action-button active-like' : 'action-button'}
          onClick={() => onLike(post)}
          aria-label={post.liked ? 'Unlike post' : 'Like post'}
        >
          <Heart size={19} fill={post.liked ? 'currentColor' : 'none'} />
          <span>{post.likeCount}</span>
        </button>
        <button
          className="action-button"
          onClick={() => setShowComments(!showComments)}
        >
          <MessageCircle size={19} />
          <span>{post.commentCount}</span>
        </button>
        <button
          className={post.saved ? 'action-button saved' : 'action-button'}
          onClick={() => onSave(post)}
        >
          <Bookmark size={18} fill={post.saved ? 'currentColor' : 'none'} />
          <span className="action-label">Save</span>
        </button>
        <button
          className="action-button share-action"
          onClick={() =>
            navigator.clipboard?.writeText(
              window.location.href + '#post-' + post.id
            )
          }
        >
          <Send size={18} />
          <span className="action-label">Share</span>
        </button>
      </div>
      {showComments && (
        <div className="comments-panel">
          {post.comments.map(item => (
            <p className="comment-line" key={item.id}>
              <strong>@{item.profiles?.username || 'member'}</strong>{' '}
              {(() => { const content = unpackStickerContent(item.body); return <>{content.text}<StickerDisplay ids={content.ids} /></>; })()}
            </p>
          ))}
          {post.comments.length === 0 && (
            <p className="muted small-text">Start the conversation.</p>
          )}
          {currentUserId && (
            <form className="comment-form" onSubmit={sendComment}>
              <input
                value={comment}
                onChange={e => setComment(e.target.value)}
                placeholder="Write a comment…"
                maxLength={1000}
              />
              <StickerPicker selected={commentStickers} onChange={setCommentStickers} label="Stickers for your comment" />
              <button
                disabled={sending || (!comment.trim() && commentStickers.length === 0)}
                aria-label="Send comment"
              >
                <Send size={17} />
              </button>
            </form>
          )}
        </div>
      )}
    </article>
  );
}

function App() {
  const [session, setSession] = useState<any>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [tab, setTab] = useState<Tab>('home');
  const [posts, setPosts] = useState<PostItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');
  const [errorText, setErrorText] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [discoverQuery, setDiscoverQuery] = useState('');
  const [discoverResults, setDiscoverResults] = useState<Profile[]>([]);
  const [followingIds, setFollowingIds] = useState<string[]>([]);
  const [pendingIds, setPendingIds] = useState<string[]>([]);
  const [incomingRequests, setIncomingRequests] = useState<any[]>([]);
  const [caption, setCaption] = useState('');
  const [postStickers, setPostStickers] = useState<string[]>([]);
  const [captionAiBusy, setCaptionAiBusy] = useState(false);
  const [captionAiError, setCaptionAiError] = useState('');
  const [captionOptions, setCaptionOptions] = useState<string[]>([]);
  const [translationLanguage, setTranslationLanguage] = useState('French');
  const [translationBusy, setTranslationBusy] = useState(false);
  const [translationError, setTranslationError] = useState('');
  const [translatedCaption, setTranslatedCaption] = useState('');
  const [discoveryBusy, setDiscoveryBusy] = useState(false);
  const [discoveryError, setDiscoveryError] = useState('');
  const [recommendations, setRecommendations] = useState<
    Array<{ postId: string; reason: string }>
  >([]);
  const [creatorRecommendations, setCreatorRecommendations] = useState<
    Array<{ creatorId: string; reason: string }>
  >([]);
  const [visibility, setVisibility] = useState<'public' | 'followers'>(
    'public'
  );
  const [postFile, setPostFile] = useState<File | null>(null);
  const videoPreviewRef = useRef<HTMLVideoElement>(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState('');
  const [videoPreviewMuted, setVideoPreviewMuted] = useState(false);
  const [videoPreviewDuration, setVideoPreviewDuration] = useState(0);
  const [videoPreviewTime, setVideoPreviewTime] = useState(0);
  const videoCaptureRef = useRef<HTMLInputElement>(null);
  const videoUploadRef = useRef<HTMLInputElement>(null);
  const photoUploadRef = useRef<HTMLInputElement>(null);
  const [postMode, setPostMode] = useState<'text' | 'photo' | 'video'>('text');
  const [posting, setPosting] = useState(false);
  const [postUploadProgress, setPostUploadProgress] = useState<number | null>(null);

  useEffect(() => {
    if (!postFile || postMode !== 'video') {
      setVideoPreviewUrl('');
      setVideoPreviewDuration(0);
      setVideoPreviewTime(0);
      return;
    }
    const previewUrl = URL.createObjectURL(postFile);
    setVideoPreviewUrl(previewUrl);
    setVideoPreviewDuration(0);
    setVideoPreviewTime(0);
    return () => URL.revokeObjectURL(previewUrl);
  }, [postFile, postMode]);
  const [editName, setEditName] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editBio, setEditBio] = useState('');
  const [privateAccount, setPrivateAccount] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileEditorOpen, setProfileEditorOpen] = useState(false);
  const [mobileMenu, setMobileMenu] = useState(false);

  const user = session?.user;

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: listener } = supabase.auth.onAuthStateChange(
      (_event, nextSession) => setSession(nextSession)
    );
    return () => listener.subscription.unsubscribe();
  }, []);

  const loadProfile = useCallback(async () => {
    if (!user?.id) {
      setProfile(null);
      setLoading(false);
      return;
    }
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .maybeSingle();
    if (error) setErrorText(error.message);
    if (data) {
      const current = data as Profile;
      setProfile(current);
      setEditName(current.display_name || '');
      setEditUsername(current.username || '');
      setEditBio(current.bio || '');
      setPrivateAccount(current.is_private);
    }
    setLoading(false);
  }, [user?.id]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  const loadFeed = useCallback(async () => {
    setLoading(true);
    setErrorText('');
    const { data, error } = await supabase
      .from('posts')
      .select(
        'id,user_id,caption,post_type,visibility,created_at,profiles!posts_user_id_fkey(id,username,display_name,bio,avatar_url,is_private),post_media(id,storage_path,media_type,storage_provider,storage_bucket,position)'
      )
      .order('created_at', { ascending: false })
      .limit(40);
    if (error) {
      setErrorText(error.message);
      setPosts([]);
      setLoading(false);
      return;
    }
    const rows = (data || []) as unknown as any[];
    const ids = rows.map(row => row.id);
    if (ids.length === 0) {
      setPosts([]);
      setLoading(false);
      return;
    }
    const [likesResult, commentsResult, savesResult] = await Promise.all([
      supabase.from('likes').select('post_id,user_id').in('post_id', ids),
      supabase
        .from('comments')
        .select(
          'id,post_id,body,user_id,created_at,profiles!comments_user_id_fkey(username,display_name)'
        )
        .in('post_id', ids)
        .order('created_at', { ascending: true })
        .limit(120),
      user?.id
        ? supabase
            .from('saved_posts')
            .select('post_id')
            .eq('user_id', user.id)
            .in('post_id', ids)
        : Promise.resolve({ data: [], error: null }),
    ]);
    const likes = likesResult.data || [];
    const comments = (commentsResult.data || []) as unknown as any[];
    const saved = savesResult.data || [];
    const mapped = await Promise.all(
      rows.map(async row => {
        const media = await Promise.all(
          (row.post_media || []).map(async (item: MediaItem) => {
            if (item.storage_provider === 'b2') {
              const { data: auth } = await supabase.auth.getSession();
              if (!auth.session?.access_token) return { ...item, signedUrl: undefined };
              try {
                const result = await api.post('/api/media/download-url', {
                  accessToken: auth.session.access_token,
                  path: item.storage_path,
                });
                return { ...item, signedUrl: result.data?.url as string | undefined };
              } catch {
                return { ...item, signedUrl: undefined };
              }
            }
            const { data: signed } = await supabase.storage
              .from(item.storage_bucket || 'poppit-media')
              .createSignedUrl(item.storage_path, 3600);
            return { ...item, signedUrl: signed?.signedUrl };
          })
        );
        const postComments = comments
          .filter(item => item.post_id === row.id)
          .slice(-4);
        return {
          ...row,
          profiles: row.profiles,
          post_media: media,
          likeCount: likes.filter(item => item.post_id === row.id).length,
          commentCount: comments.filter(item => item.post_id === row.id).length,
          liked: Boolean(
            user?.id &&
            likes.some(
              item => item.post_id === row.id && item.user_id === user.id
            )
          ),
          saved: saved.some(item => item.post_id === row.id),
          comments: postComments,
        } as PostItem;
      })
    );
    setPosts(mapped);
    setLoading(false);
  }, [user?.id]);

  const loadSocial = useCallback(async () => {
    if (!user?.id) return;
    const [following, pending, incoming] = await Promise.all([
      supabase
        .from('follows')
        .select('following_id')
        .eq('follower_id', user.id),
      supabase
        .from('follow_requests')
        .select('target_id')
        .eq('requester_id', user.id)
        .eq('status', 'pending'),
      supabase
        .from('follow_requests')
        .select(
          'id,requester_id,created_at,profiles:profiles!follow_requests_requester_id_fkey(id,username,display_name,avatar_url)'
        )
        .eq('target_id', user.id)
        .eq('status', 'pending'),
    ]);
    setFollowingIds((following.data || []).map(item => item.following_id));
    setPendingIds((pending.data || []).map(item => item.target_id));
    setIncomingRequests((incoming.data || []) as any[]);
  }, [user?.id]);

  useEffect(() => {
    void loadFeed();
  }, [loadFeed, refresh]);
  useEffect(() => {
    void loadSocial();
  }, [loadSocial]);

  async function generateCaptionOptions() {
    const brief = caption.trim();
    const accessToken = session?.access_token;
    if (!accessToken) {
      setCaptionAiError('Your session has expired. Sign in again to use the caption assistant.');
      return;
    }
    if (brief.length < 4) {
      setCaptionAiError('Write a short idea first, then ask POPPIT AI for caption drafts.');
      return;
    }
    setCaptionAiBusy(true);
    setCaptionAiError('');
    setCaptionOptions([]);
    try {
      const response = await api.post('/api/ai/captions', { accessToken, brief });
      const payload = response.data as { captions?: unknown };
      const options = Array.isArray(payload.captions)
        ? payload.captions.filter(
            (item): item is string =>
              typeof item === 'string' && item.trim().length > 0 && item.length <= 2200
          )
        : [];
      if (options.length === 0) {
        throw new Error('No caption drafts were returned. Please try again.');
      }
      setCaptionOptions(options.slice(0, 3));
    } catch (error) {
      setCaptionAiError(
        error instanceof Error
          ? error.message
          : 'The caption assistant is unavailable. Please try again.'
      );
    } finally {
      setCaptionAiBusy(false);
    }
  }

  async function translateCaption() {
    const text = caption.trim();
    const accessToken = session?.access_token;
    if (!accessToken) { setTranslationError('Please sign in again to translate your caption.'); return; }
    if (!text) { setTranslationError('Write a caption before translating it.'); return; }
    setTranslationBusy(true); setTranslationError(''); setTranslatedCaption('');
    try {
      const response = await api.post('/api/ai/translate-caption', { accessToken, text, language: translationLanguage });
      const result = response.data as { translation?: unknown };
      if (typeof result.translation !== 'string' || !result.translation.trim()) throw new Error('No translation was returned. Please try again.');
      setTranslatedCaption(result.translation);
    } catch (error) {
      setTranslationError(error instanceof Error ? error.message : 'Translation is unavailable right now.');
    } finally { setTranslationBusy(false); }
  }

  async function loadPersonalisedDiscovery() {
    const accessToken = session?.access_token;
    if (!accessToken) {
      setDiscoveryError('Your session has expired. Sign in again to personalise discovery.');
      return;
    }
    setDiscoveryBusy(true);
    setDiscoveryError('');
    setRecommendations([]);
    setCreatorRecommendations([]);
    try {
      const response = await api.post('/api/ai/discover', { accessToken });
      const payload = response.data as {
        recommendations?: unknown;
        creators?: unknown;
      };
      const nextPosts = Array.isArray(payload.recommendations)
        ? payload.recommendations.filter(
            (item): item is { postId: string; reason: string } =>
              Boolean(
                item &&
                  typeof item === 'object' &&
                  typeof (item as { postId?: unknown }).postId === 'string' &&
                  typeof (item as { reason?: unknown }).reason === 'string'
              )
          )
        : [];
      const nextCreators = Array.isArray(payload.creators)
        ? payload.creators.filter(
            (item): item is { creatorId: string; reason: string } =>
              Boolean(
                item &&
                  typeof item === 'object' &&
                  typeof (item as { creatorId?: unknown }).creatorId === 'string' &&
                  typeof (item as { reason?: unknown }).reason === 'string'
              )
          )
        : [];
      setRecommendations(nextPosts.slice(0, 8));
      setCreatorRecommendations(nextCreators.slice(0, 5));
      if (nextPosts.length === 0 && nextCreators.length === 0) {
        setDiscoveryError('There are not enough public posts yet to make useful recommendations. Try again after more creators post.');
      }
    } catch (error) {
      setDiscoveryError(
        error instanceof Error
          ? error.message
          : 'Personalised discovery is temporarily unavailable. Please try again.'
      );
    } finally {
      setDiscoveryBusy(false);
    }
  }

  async function signOut() {
    await supabase.auth.signOut();
    setTab('home');
    setPosts([]);
  }

  async function searchProfiles(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    const query = discoverQuery.trim();
    if (query.length < 2) {
      setDiscoverResults([]);
      return;
    }
    const { data, error } = await supabase
      .from('profiles')
      .select('id,username,display_name,bio,avatar_url,is_private')
      .ilike('username', `%${query.replace(/[%_]/g, '')}%`)
      .neq('id', user?.id || '')
      .limit(15);
    if (error) setErrorText(error.message);
    setDiscoverResults((data || []) as Profile[]);
  }

  async function toggleFollow(target: Profile) {
    if (!user?.id) return;
    setErrorText('');
    if (target.is_private) {
      if (pendingIds.includes(target.id)) {
        const { error } = await supabase
          .from('follow_requests')
          .delete()
          .eq('requester_id', user.id)
          .eq('target_id', target.id);
        if (error) setErrorText(error.message);
      } else {
        const { error } = await supabase
          .from('follow_requests')
          .insert({ requester_id: user.id, target_id: target.id });
        if (error) setErrorText(error.message);
      }
    } else if (followingIds.includes(target.id)) {
      const { error } = await supabase
        .from('follows')
        .delete()
        .eq('follower_id', user.id)
        .eq('following_id', target.id);
      if (error) setErrorText(error.message);
    } else {
      const { error } = await supabase
        .from('follows')
        .insert({ follower_id: user.id, following_id: target.id });
      if (error) setErrorText(error.message);
    }
    await loadSocial();
  }

  async function acceptRequest(requestId: string) {
    const { error } = await supabase
      .from('follow_requests')
      .update({ status: 'accepted' })
      .eq('id', requestId);
    if (error) setErrorText(error.message);
    await loadSocial();
    setNotice('Follow request accepted.');
  }

  async function rejectRequest(requestId: string) {
    const { error } = await supabase
      .from('follow_requests')
      .delete()
      .eq('id', requestId);
    if (error) setErrorText(error.message);
    await loadSocial();
  }

  async function createPost(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user?.id || posting) return;
    if (postMode !== 'text' && !postFile) {
      setErrorText(postMode === 'video' ? 'Choose a video before publishing.' : 'Choose a photo before publishing.');
      return;
    }
    if (postFile && postMode === 'text') {
      setErrorText('Choose Photo or Video mode to attach media.');
      return;
    }
    if (!caption.trim() && !postFile && postStickers.length === 0) {
      setErrorText('Add text, a sticker, or media before publishing.');
      return;
    }
    if (caption.length > 2200) {
      setErrorText('Your caption is too long.');
      return;
    }
    if (postFile && postFile.size > POPPIT_VIDEO_UPLOAD_LIMIT) {
      setErrorText('This file is larger than POPPIT’s 100 MB upload limit. Choose a smaller file.');
      return;
    }
    const videoContentType = postFile && postMode === 'video'
      ? getVideoContentType(postFile)
      : null;
    if (postFile && postMode === 'video' && !videoContentType) {
      setErrorText('Unsupported video. Choose an MP4, WebM or iPhone MOV video.');
      return;
    }
    if (postFile && postMode === 'photo' && !['image/jpeg', 'image/png', 'image/webp'].includes(postFile.type)) {
      setErrorText('Unsupported photo. Choose a JPG, PNG or WebP image.');
      return;
    }

    setPosting(true);
    setPostUploadProgress(postMode === 'video' ? 0 : null);
    setErrorText('');
    const postType = postFile
      ? postMode === 'video' ? 'video' : 'photo'
      : 'text';
    let createdPostId: string | null = null;
    let uploadedPath: string | null = null;
    let uploadedProvider: 'b2' | 'supabase' = 'supabase';

    try {
      const { data: created, error: createError } = await supabase
        .from('posts')
        .insert({
          user_id: user.id,
          caption: packStickerContent(caption, postStickers),
          post_type: postType,
          visibility,
        })
        .select('id')
        .single();

      if (createError || !created?.id) {
        throw new Error(createError?.message || 'Could not create your post. Please try again.');
      }
      createdPostId = created.id;

      if (postFile) {
        const safeName = postFile.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-90) || 'upload';
        uploadedPath = `${user.id}/${created.id}/${Date.now()}-${safeName}`;
        const { data: authData, error: authError } = await supabase.auth.getSession();
        if (authError || !authData.session?.access_token) {
          throw new Error('Your sign-in session expired. Sign in again, then publish your media.');
        }
        const accessToken = authData.session.access_token;
        const contentType = postType === 'video' ? videoContentType : postFile.type;
        if (!contentType) throw new Error('The selected media type is not supported.');

        uploadedProvider = 'b2';
        try {
          const signed = await api.post('/api/media/upload-url', {
            accessToken, path: uploadedPath, contentType, size: postFile.size,
          });
          const uploadUrl = signed.data?.uploadUrl;
          const uploadHeaders = signed.data?.headers as Record<string, string>;
          if (typeof uploadUrl !== 'string') throw new Error('Backblaze did not return an upload URL.');
          const uploaded = await fetch(uploadUrl, {
            method: 'PUT', headers: uploadHeaders, body: postFile,
          });
          if (!uploaded.ok) throw new Error('Backblaze upload failed.');
          setPostUploadProgress(100);
        } catch {
          if (postFile.size > 50 * 1024 * 1024) {
            throw new Error('Backblaze upload could not be completed. Files over 50 MB require Backblaze; please try again.');
          }
          uploadedProvider = 'supabase';
          if (postType === 'video') {
            await uploadVideoResumably(postFile, uploadedPath, accessToken, contentType, setPostUploadProgress);
          } else {
            const { error: uploadError } = await supabase.storage
              .from('poppit-media')
              .upload(uploadedPath, postFile, { upsert: false, contentType, cacheControl: '3600' });
            if (uploadError) throw new Error(`Photo upload failed: ${uploadError.message}`);
          }
        }

        const { error: mediaError } = await supabase.from('post_media').insert({
          post_id: created.id,
          storage_path: uploadedPath,
          media_type: postType === 'video' ? 'video' : 'image',
          storage_provider: uploadedProvider,
          storage_bucket: 'poppit-media',
          position: 0,
        });
        if (mediaError) {
          throw new Error(`The file uploaded, but POPPIT could not attach it to the post: ${mediaError.message}`);
        }
      }
    } catch (error) {
      if (uploadedPath) {
        if (uploadedProvider === 'b2') {
          try {
            const { data: authData } = await supabase.auth.getSession();
            if (authData.session?.access_token) {
              await api.post('/api/media/delete', { accessToken: authData.session.access_token, path: uploadedPath });
            }
          } catch (cleanupError) {
            console.error('Could not clean up failed B2 media:', cleanupError);
          }
        } else {
          const { error: cleanupError } = await supabase.storage.from('poppit-media').remove([uploadedPath]);
          if (cleanupError) console.error('Could not clean up failed post media:', cleanupError.message);
        }
      }
      if (createdPostId) {
        const { error: cleanupError } = await supabase.from('posts').delete().eq('id', createdPostId);
        if (cleanupError) console.error('Could not clean up failed post:', cleanupError.message);
      }
      setErrorText(error instanceof Error ? error.message : 'Publishing failed unexpectedly. Please try again.');
      setPostUploadProgress(null);
      setPosting(false);
      return;
    }

    setCaption('');
    setPostStickers([]);
    setPostFile(null);
    setPostMode('text');
    setPostUploadProgress(null);
    setPosting(false);
    setNotice('Your post is live.');
    setTab('home');
    setRefresh(value => value + 1);
  }

  async function toggleLike(post: PostItem) {
    if (!user?.id) return;
    if (post.liked) {
      const { error } = await supabase
        .from('likes')
        .delete()
        .eq('user_id', user.id)
        .eq('post_id', post.id);
      if (error) setErrorText(error.message);
    } else {
      const { error } = await supabase
        .from('likes')
        .insert({ user_id: user.id, post_id: post.id });
      if (error) setErrorText(error.message);
    }
    setRefresh(value => value + 1);
  }

  async function toggleSave(post: PostItem) {
    if (!user?.id) return;
    if (post.saved) {
      const { error } = await supabase
        .from('saved_posts')
        .delete()
        .eq('user_id', user.id)
        .eq('post_id', post.id);
      if (error) setErrorText(error.message);
    } else {
      const { error } = await supabase
        .from('saved_posts')
        .insert({ user_id: user.id, post_id: post.id });
      if (error) setErrorText(error.message);
    }
    setRefresh(value => value + 1);
  }

  async function addComment(postId: string, body: string): Promise<boolean> {
    const accessToken = session?.access_token;
    if (!user?.id || !accessToken) return false;
    try {
      const cleanBody = unpackStickerContent(body).text;
      const check = await api.post('/api/ai/check-comment', { accessToken, text: cleanBody || 'Sticker reaction' });
      const result = check.data as { allowed?: unknown; suggestion?: unknown };
      if (result.allowed !== true) {
        setNotice(typeof result.suggestion === 'string' && result.suggestion
          ? 'Please edit your comment: ' + result.suggestion
          : 'Please edit your comment so it follows POPPIT community guidelines.');
        return false;
      }
      const { error } = await supabase.from('comments').insert({ post_id: postId, user_id: user.id, body });
      if (error) { setErrorText(error.message); return false; }
      setNotice('Comment added.'); setRefresh(value => value + 1); return true;
    } catch (error) {
      setErrorText(error instanceof Error ? error.message : 'The comment safety check is unavailable. Please try again.');
      return false;
    }
  }

  async function reportPost(post: PostItem) {
    if (!user?.id) return;
    const { error } = await supabase.from('reports').insert({
      reporter_id: user.id,
      reported_user_id: post.user_id,
      post_id: post.id,
      reason: 'other',
      details: 'Reported from the post menu.',
    });
    if (error) setErrorText(error.message);
    else setNotice('Thanks. Your report has been sent for review.');
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user?.id || !profile) return;
    if (!/^[a-zA-Z0-9_]{3,24}$/.test(editUsername)) {
      setErrorText('Username must be 3–24 letters, numbers or underscores.');
      return;
    }
    setSavingProfile(true);
    const { data, error } = await supabase
      .from('profiles')
      .update({
        display_name: editName.trim(),
        username: editUsername.trim(),
        bio: editBio.trim(),
        is_private: privateAccount,
      })
      .eq('id', user.id)
      .select('*')
      .single();
    setSavingProfile(false);
    if (error) {
      setErrorText(error.message);
      return;
    }
    setProfile(data as Profile);
    setProfileEditorOpen(false);
    setNotice('Profile updated.');
    setRefresh(value => value + 1);
  }

  async function uploadAvatar(file?: File) {
    if (!file || !user?.id || !profile) return;
    if (
      !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
      file.size > 5 * 1024 * 1024
    ) {
      setErrorText('Choose a JPG, PNG or WebP image under 5 MB.');
      return;
    }
    const extension =
      file.type === 'image/png'
        ? 'png'
        : file.type === 'image/webp'
          ? 'webp'
          : 'jpg';
    const path = `${user.id}/avatar.${extension}`;
    const { error: uploadError } = await supabase.storage
      .from('poppit-avatars')
      .upload(path, file, { upsert: true, contentType: file.type });
    if (uploadError) {
      setErrorText(uploadError.message);
      return;
    }
    const { data } = supabase.storage.from('poppit-avatars').getPublicUrl(path);
    const { data: updated, error } = await supabase
      .from('profiles')
      .update({ avatar_url: data.publicUrl })
      .eq('id', user.id)
      .select('*')
      .single();
    if (error) setErrorText(error.message);
    else {
      setProfile(updated as Profile);
      setNotice('Profile photo updated.');
    }
  }

  async function blockProfile(targetId: string) {
    if (!user?.id || targetId === user.id) return;
    const { error } = await supabase
      .from('user_blocks')
      .insert({ blocker_id: user.id, blocked_id: targetId });
    if (error) setErrorText(error.message);
    else {
      setNotice('Account blocked. Their posts will no longer appear for you.');
      setRefresh(value => value + 1);
    }
  }

  const visiblePosts = useMemo(() => {
    if (tab === 'saved') return posts.filter(post => post.saved);
    if (tab === 'profile' && profile)
      return posts.filter(post => post.user_id === profile.id);
    return posts;
  }, [posts, tab, profile]);

  const navItems: { id: Tab; label: string; icon: typeof Home }[] = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'discover', label: 'Discover', icon: Compass },
    { id: 'create', label: 'Create', icon: Plus },
    { id: 'inbox', label: 'Inbox', icon: MessageCircle },
    { id: 'notifications', label: 'Activity', icon: Bell },
    { id: 'saved', label: 'Saved', icon: Bookmark },
    { id: 'profile', label: 'Profile', icon: UserRound },
  ];

  if (!user) return <AuthScreen />;
  if (loading && !profile)
    return (
      <div className="loading-screen">
        <BrandMark />
        <span>Getting your space ready…</span>
      </div>
    );

  return (
    <div className="app-shell">
      <aside className={mobileMenu ? 'sidebar open' : 'sidebar'}>
        <div className="sidebar-brand">
          <BrandMark />
          <span>POPPIT</span>
          <button
            className="mobile-close icon-button"
            onClick={() => setMobileMenu(false)}
          >
            <X size={20} />
          </button>
        </div>
        <div className="sidebar-label">YOUR SPACE</div>
        <nav className="side-nav">
          {navItems.map(item => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                className={tab === item.id ? 'nav-link selected' : 'nav-link'}
                onClick={() => {
                  setTab(item.id);
                  setMobileMenu(false);
                  setNotice('');
                }}
              >
                <Icon size={19} strokeWidth={tab === item.id ? 2.4 : 1.8} />
                <span>{item.label}</span>
                {item.id === 'notifications' && incomingRequests.length > 0 && (
                  <i className="nav-count">{incomingRequests.length}</i>
                )}
              </button>
            );
          })}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-tip">
            <Sparkles size={17} />
            <strong>Keep it POPPIT.</strong>
            <p>Good moments are better when shared.</p>
          </div>
          <button className="account-mini" onClick={() => setTab('profile')}>
            <Avatar profile={profile} size="sm" />
            <span>
              <strong>{profile?.display_name || 'Your profile'}</strong>
              <small>@{profile?.username || 'member'}</small>
            </span>
            <ChevronRight size={16} />
          </button>
          <button className="logout-link" onClick={signOut}>
            <LogOut size={17} /> Sign out
          </button>
        </div>
      </aside>

      <main className="main-column">
        <header className="topbar">
          <button
            className="mobile-menu icon-button"
            onClick={() => setMobileMenu(true)}
          >
            <Menu size={21} />
          </button>
          <div className="mobile-brand">
            <BrandMark />
            <b>POPPIT</b>
          </div>
          <div className="topbar-context">
            <span className="eyebrow">
              {tab === 'home'
                ? 'YOUR DAILY DOSE'
                : tab === 'discover'
                  ? 'FIND YOUR PEOPLE'
                  : tab.toUpperCase()}
            </span>
            <h1>
              {tab === 'home'
                ? 'The feed'
                : tab === 'discover'
                  ? 'Explore POPPIT'
                  : tab === 'create'
                    ? 'Make a post'
                    : tab === 'profile'
                      ? 'Your channel'
                      : tab === 'saved'
                        ? 'Saved for later'
                        : tab === 'notifications'
                          ? 'Your activity'
                          : 'Your inbox'}
            </h1>
          </div>
          <button className="top-avatar" onClick={() => setTab('profile')}>
            <Avatar profile={profile} size="sm" />
          </button>
        </header>

        {(notice || errorText) && (
          <div
            className={errorText ? 'toast toast-error' : 'toast'}
            role="status"
          >
            {errorText || notice}
            <button
              onClick={() => {
                setNotice('');
                setErrorText('');
              }}
            >
              <X size={15} />
            </button>
          </div>
        )}

        {tab === 'home' && (
          <>
            <StoriesStrip profile={profile} userId={user.id} />
            <div className="feed-toolbar">
              <div>
                <button className="feed-filter active">For you</button>
                <button
                  className="feed-filter"
                  onClick={() =>
                    setNotice(
                      'Following feed is being refined for the next release.'
                    )
                  }
                >
                  Following
                </button>
              </div>
              <button className="text-action" onClick={() => setTab('create')}>
                <Plus size={16} /> Create post
              </button>
            </div>
            {visiblePosts.length ? (
              <div className="feed-list">
                {visiblePosts.map(post => (
                  <PostCard
                    key={post.id}
                    post={post}
                    currentUserId={user.id}
                    onLike={toggleLike}
                    onSave={toggleSave}
                    onComment={addComment}
                    onReport={reportPost}
                    onOpenProfile={() => setTab('discover')}
                  />
                ))}
              </div>
            ) : (
              <div className="empty-state">
                <div className="empty-icon">
                  <Sparkles size={25} />
                </div>
                <h3>Your feed is a blank canvas.</h3>
                <p>
                  Be the first to post, or make your profile public so people
                  can discover your channel.
                </p>
                <button
                  className="primary-btn"
                  onClick={() => setTab('create')}
                >
                  Create your first post <ChevronRight size={17} />
                </button>
                <button
                  className="secondary-btn"
                  onClick={() => setTab('profile')}
                >
                  Set up your profile
                </button>
              </div>
            )}
          </>
        )}

        {tab === 'discover' && (
          <section className="content-section">
            <div className="section-intro">
              <p className="eyebrow blue">DISCOVER WHAT'S OUT THERE</p>
              <h2>Find your next follow.</h2>
              <p className="muted">
                Search public POPPIT profiles by username.
              </p>
            </div>
            <section className="ai-discovery-panel">
              <div className="ai-feature-heading">
                <div>
                  <p className="eyebrow blue">POPPIT PICKS</p>
                  <h3>Made around your interests.</h3>
                  <p className="muted">
                    Discover public posts and creators using topics you like and creators you follow.
                  </p>
                </div>
                <button
                  type="button"
                  className="secondary-btn ai-run-button"
                  onClick={() => void loadPersonalisedDiscovery()}
                  disabled={discoveryBusy}
                >
                  <Sparkles size={16} />
                  {discoveryBusy ? 'Finding picks…' : 'Find my picks'}
                </button>
              </div>
              {discoveryError && (
                <div className="ai-error" role="alert">
                  <span>{discoveryError}</span>
                  <button
                    type="button"
                    className="ai-retry"
                    onClick={() => void loadPersonalisedDiscovery()}
                    disabled={discoveryBusy}
                  >
                    Try again
                  </button>
                </div>
              )}
              {creatorRecommendations.length > 0 && (
                <div className="ai-recommendation-group">
                  <h4>Creators to explore</h4>
                  <div className="creator-list">
                    {creatorRecommendations.map(item => {
                      const person = posts.find(
                        post =>
                          post.user_id === item.creatorId &&
                          post.visibility === 'public' &&
                          !post.profiles.is_private
                      )?.profiles;
                      if (!person) return null;
                      return (
                        <div className="creator-card" key={item.creatorId}>
                          <Avatar profile={person} size="lg" />
                          <div className="creator-details">
                            <strong>{person.display_name || person.username}</strong>
                            <small>@{person.username} · Suggested for you</small>
                            <p>{item.reason}</p>
                          </div>
                          <button
                            className={
                              followingIds.includes(person.id)
                                ? 'follow-btn following'
                                : 'follow-btn'
                            }
                            onClick={() => void toggleFollow(person)}
                          >
                            {followingIds.includes(person.id) ? 'Following' : 'Follow'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
              {recommendations.length > 0 && (
                <div className="ai-recommendation-group">
                  <h4>Posts picked for you</h4>
                  <div className="feed-list">
                    {recommendations.map(item => {
                      const post = posts.find(
                        candidate =>
                          candidate.id === item.postId &&
                          candidate.visibility === 'public' &&
                          !candidate.profiles.is_private
                      );
                      if (!post) return null;
                      return (
                        <div className="ai-recommended-post" key={item.postId}>
                          <p className="ai-reason">
                            <Sparkles size={14} /> {item.reason}
                          </p>
                          <PostCard
                            post={post}
                            currentUserId={user.id}
                            onLike={toggleLike}
                            onSave={toggleSave}
                            onComment={addComment}
                            onReport={reportPost}
                            onOpenProfile={() => setTab('discover')}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
              {!discoveryBusy &&
                recommendations.length === 0 &&
                creatorRecommendations.length === 0 &&
                !discoveryError && (
                  <p className="ai-empty">
                    Select “Find my picks” to get recommendations. POPPIT uses public posts only—never private posts or messages.
                  </p>
                )}
              <p className="ai-privacy-note">
                Recommendations use public post captions and your likes/follows. Private posts, private messages and sensitive profile details are excluded.
              </p>
            </section>
            <form className="search-form" onSubmit={searchProfiles}>
              <Search size={19} />
              <input
                value={discoverQuery}
                onChange={e => setDiscoverQuery(e.target.value)}
                placeholder="Search usernames…"
              />
              <button className="primary-btn" type="submit">
                Search
              </button>
            </form>
            <div className="creator-list">
              {discoverResults.map(person => (
                <div className="creator-card" key={person.id}>
                  <Avatar profile={person} size="lg" />
                  <div className="creator-details">
                    <strong>{person.display_name || person.username}</strong>
                    <small>
                      @{person.username}{' '}
                      {person.is_private ? '· Private' : '· Creator'}
                    </small>
                    <p>{person.bio || 'Finding their own corner of POPPIT.'}</p>
                  </div>
                  <button
                    className={
                      followingIds.includes(person.id)
                        ? 'follow-btn following'
                        : pendingIds.includes(person.id)
                          ? 'follow-btn following'
                          : 'follow-btn'
                    }
                    onClick={() => toggleFollow(person)}
                  >
                    {followingIds.includes(person.id)
                      ? 'Following'
                      : pendingIds.includes(person.id)
                        ? 'Requested'
                        : person.is_private
                          ? 'Request'
                          : 'Follow'}
                  </button>
                  <button
                    className="icon-button"
                    title="Block account"
                    onClick={() => blockProfile(person.id)}
                  >
                    <ShieldAlert size={17} />
                  </button>
                </div>
              ))}
            </div>
            {discoverResults.length === 0 && (
              <div className="empty-discover">
                <Users size={25} />
                <p>Search for a creator to get started.</p>
              </div>
            )}
          </section>
        )}

        {tab === 'create' && (
          <section className="content-section create-section">
            <div className="section-intro">
              <p className="eyebrow blue">YOUR VOICE, YOUR FORMAT</p>
              <h2>What's happening?</h2>
              <p className="muted">
                Share a thought, photo or video with your community.
              </p>
            </div>
            <div className="creator-launcher" aria-label="Choose how to create">
              <button type="button" className="creator-launch-option creator-record" onClick={() => videoCaptureRef.current?.click()}>
                <span className="creator-launch-icon"><Video size={24} /></span>
                <strong>Record</strong>
                <small>Make a new video</small>
              </button>
              <button type="button" className="creator-launch-option" onClick={() => videoUploadRef.current?.click()}>
                <span className="creator-launch-icon"><ImagePlus size={24} /></span>
                <strong>Upload</strong>
                <small>Choose a video</small>
              </button>
              <button type="button" className="creator-launch-option" onClick={() => photoUploadRef.current?.click()}>
                <span className="creator-launch-icon"><Camera size={24} /></span>
                <strong>Photo</strong>
                <small>Share a picture</small>
              </button>
              <button type="button" className="creator-launch-option" onClick={() => { setPostMode('text'); setPostFile(null); }}>
                <span className="creator-launch-icon"><MessageCircle size={24} /></span>
                <strong>Text</strong>
                <small>Share a thought</small>
              </button>
              <input ref={videoCaptureRef} className="creator-hidden-input" type="file" accept="video/*" capture="environment" onChange={event => { const file = event.target.files?.[0]; if (file) { setPostMode('video'); setPostFile(file); } event.target.value = ''; }} />
              <input ref={videoUploadRef} className="creator-hidden-input" type="file" accept="video/mp4,video/webm,video/quicktime,.mov" onChange={event => { const file = event.target.files?.[0]; if (file) { setPostMode('video'); setPostFile(file); } event.target.value = ''; }} />
              <input ref={photoUploadRef} className="creator-hidden-input" type="file" accept="image/jpeg,image/png,image/webp" onChange={event => { const file = event.target.files?.[0]; if (file) { setPostMode('photo'); setPostFile(file); } event.target.value = ''; }} />
            </div>
            <form className="composer-card" onSubmit={createPost}>
              <div className="composer-author">
                <Avatar profile={profile} />
                <span>
                  <strong>{profile?.display_name || 'Your channel'}</strong>
                  <small>@{profile?.username}</small>
                </span>
              </div>
              <div className="caption-ai-tools">
                <button type="button" className="secondary-btn" onClick={() => void generateCaptionOptions()} disabled={captionAiBusy || caption.trim().length < 4}>
                  <Sparkles size={16} /> {captionAiBusy ? 'Writing ideas…' : 'Draft captions with AI'}
                </button>
                <span className="tiny-note">Start with a rough idea. Choose a draft to edit it before posting.</span>
              </div>
              <div className="caption-translate-tools">
                <label htmlFor="caption-language">Translate caption</label>
                <select id="caption-language" value={translationLanguage} onChange={event => setTranslationLanguage(event.target.value)}>
                  <option>English</option><option>French</option><option>Spanish</option><option>Arabic</option><option>Portuguese</option><option>Hausa</option><option>Yoruba</option><option>Igbo</option><option>Swahili</option>
                </select>
                <button type="button" className="secondary-btn" onClick={() => void translateCaption()} disabled={translationBusy || !caption.trim()}>
                  <Languages size={16} /> {translationBusy ? 'Translating…' : 'Translate'}
                </button>
              </div>
              {translationError && <div className="ai-error" role="alert">{translationError}</div>}
              {translatedCaption && <div className="caption-options"><strong>Translation · {translationLanguage}</strong><p>{translatedCaption}</p><button type="button" className="secondary-btn" onClick={() => { setCaption(translatedCaption); setTranslatedCaption(''); }}>Use translation</button></div>}
              {captionAiError && (
                <div className="ai-error" role="alert">
                  <span>{captionAiError}</span>
                  <button
                    type="button"
                    className="ai-retry"
                    onClick={() => void generateCaptionOptions()}
                    disabled={captionAiBusy || caption.trim().length < 4}
                  >
                    Try again
                  </button>
                </div>
              )}
              {captionOptions.length > 0 && (
                <div className="caption-options">
                  <strong>Choose a caption draft</strong>
                  {captionOptions.map((option, index) => (
                    <button
                      type="button"
                      className="caption-option"
                      key={index}
                      onClick={() => {
                        setCaption(option);
                        setCaptionOptions([]);
                        setCaptionAiError('');
                      }}
                    >
                      <span>{option}</span>
                      <small>Use this draft</small>
                    </button>
                  ))}
                </div>
              )}
              <div className="post-mode-switch" role="tablist" aria-label="Choose post type">
                <button type="button" role="tab" aria-selected={postMode === 'text'} className={postMode === 'text' ? 'active' : ''} onClick={() => { setPostMode('text'); setPostFile(null); }}><MessageCircle size={17} /> Text</button>
                <button type="button" role="tab" aria-selected={postMode === 'photo'} className={postMode === 'photo' ? 'active' : ''} onClick={() => { setPostMode('photo'); setPostFile(null); }}><ImagePlus size={17} /> Photo</button>
                <button type="button" role="tab" aria-selected={postMode === 'video'} className={postMode === 'video' ? 'active' : ''} onClick={() => { setPostMode('video'); setPostFile(null); }}><Video size={17} /> Video</button>
              </div>
              {postMode === 'video' && postFile && videoPreviewUrl && (
                <section className="video-edit-panel" aria-label="Video preview and edit">
                  <div className="video-edit-heading">
                    <div>
                      <strong>Video preview</strong>
                      <small>Check your clip before sharing.</small>
                    </div>
                    <button type="button" className="video-sound-toggle" onClick={() => setVideoPreviewMuted(value => !value)} aria-pressed={videoPreviewMuted}>
                      {videoPreviewMuted ? <VolumeX size={17} /> : <Volume2 size={17} />}
                      {videoPreviewMuted ? 'Preview muted' : 'Original sound'}
                    </button>
                  </div>
                  <video
                    ref={videoPreviewRef}
                    className="video-edit-preview"
                    src={videoPreviewUrl}
                    controls
                    playsInline
                    muted={videoPreviewMuted}
                    onLoadedMetadata={event => setVideoPreviewDuration(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0)}
                    onTimeUpdate={event => setVideoPreviewTime(event.currentTarget.currentTime)}
                  />
                  {videoPreviewDuration > 0 && (
                    <div className="video-preview-timeline">
                      <input
                        aria-label="Preview position"
                        type="range"
                        min={0}
                        max={videoPreviewDuration}
                        step={0.1}
                        value={Math.min(videoPreviewTime, videoPreviewDuration)}
                        onChange={event => {
                          const nextTime = Number(event.target.value);
                          setVideoPreviewTime(nextTime);
                          if (videoPreviewRef.current) videoPreviewRef.current.currentTime = nextTime;
                        }}
                      />
                      <div><span>{Math.floor(videoPreviewTime)}s</span><span>{Math.ceil(videoPreviewDuration)}s</span></div>
                    </div>
                  )}
                  <p className="video-edit-note">Sound setting controls the preview only. POPPIT keeps the original audio in the uploaded video.</p>
                </section>
              )}
              <textarea
                value={caption}
                onChange={e => setCaption(e.target.value)}
                placeholder={postMode === 'video' ? 'Add a caption to your video…' : postMode === 'photo' ? 'Write something about your photo…' : 'What’s on your mind? Share a thought…'}
                maxLength={2200}
                rows={5}
              />
              <StickerPicker selected={postStickers} onChange={setPostStickers} label="Stickers for your post" />
              {postFile && (
                <div className="file-chip">
                  <span>{postFile.name}</span>
                  <button type="button" onClick={() => setPostFile(null)}>
                    <X size={15} />
                  </button>
                </div>
              )}
              <div className="composer-bottom">
                <label className="upload-choice">
                  <input
                    type="file"
                    accept={postMode === 'photo' ? 'image/jpeg,image/png,image/webp' : postMode === 'video' ? 'video/mp4,video/webm,video/quicktime,.mov' : 'image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime,.mov'}
                    disabled={posting}
                    onChange={e => setPostFile(e.target.files?.[0] || null)}
                  />
                  {postMode === 'video' ? <Video size={18} /> : <ImagePlus size={18} />}
                  <span>{postMode === 'video' ? 'Choose video' : postMode === 'photo' ? 'Choose photo' : 'Add media'}</span>
                </label>
                {postMode === 'video' && <span className="tiny-note">MP4, WebM or iPhone MOV · Maximum 100 MB per video.</span>}
                {postMode === 'photo' && <span className="tiny-note">JPG, PNG or WebP · Maximum 50 MB per file.</span>}
                <select
                  value={visibility}
                  onChange={e =>
                    setVisibility(e.target.value as 'public' | 'followers')
                  }
                >
                  <option value="public">Public post</option>
                  <option value="followers">Followers only</option>
                </select>
                <span className="char-count">{caption.length}/2200</span>
              </div>
              {posting && postMode === 'video' && (
                <div className="post-upload-progress" role="status" aria-live="polite">
                  <div className="post-upload-progress-label">
                    <span>Uploading video</span>
                    <strong>{postUploadProgress ?? 0}%</strong>
                  </div>
                  <div className="post-upload-progress-track">
                    <span style={{ width: `${postUploadProgress ?? 0}%` }} />
                  </div>
                  <small>Keep POPPIT open until the upload finishes.</small>
                </div>
              )}
              <div className="composer-submit">
                <span className="tiny-note">
                  <LockKeyhole size={13} /> Your account privacy still applies.
                </span>
                <button className="primary-btn" disabled={posting}>
                  {posting ? postMode === 'video' ? 'Uploading video…' : 'Publishing…' : 'Publish post'} <Send size={16} />
                </button>
              </div>
            </form>
            <div className="creator-note">
              <Video size={19} />
              <div>
                <strong>Video creators welcome.</strong>
                <p>
                  Upload MP4 or WebM videos up to 100 MB in this first release.
                  Dedicated streaming, playlists and connected series are
                  planned next.
                </p>
              </div>
            </div>
          </section>
        )}

        {tab === 'profile' && profile && (
          <section className="content-section profile-section">
            <div className="profile-cover">
              <div className="cover-glow" />
              <span className="eyebrow">YOUR POPPIT CHANNEL</span>
            </div>
            <div className="profile-hero">
              <div className="profile-avatar-wrap">
                <Avatar profile={profile} size="lg" />
                <label className="avatar-edit" title="Change profile photo">
                  <Camera size={15} />
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={e => uploadAvatar(e.target.files?.[0])}
                  />
                </label>
              </div>
              <div className="profile-hero-copy">
                <h2>{profile.display_name || 'Your name'}</h2>
                <p>@{profile.username}</p>
                <span className="privacy-chip">
                  {profile.is_private ? (
                    <>
                      <LockKeyhole size={13} /> Private account
                    </>
                  ) : (
                    <>
                      <Globe2 size={13} /> Public account
                    </>
                  )}
                </span>
              </div>
            </div>
            <div className="profile-stats">
              <div>
                <strong>
                  {posts.filter(post => post.user_id === profile.id).length}
                </strong>
                <span>Posts</span>
              </div>
              <div>
                <strong>{followingIds.length}</strong>
                <span>Following</span>
              </div>
              <div>
                <strong>{incomingRequests.length}</strong>
                <span>Requests</span>
              </div>
            </div>
            {!profileEditorOpen ? (
              <button
                className="primary-btn"
                type="button"
                onClick={() => setProfileEditorOpen(true)}
              >
                Edit profile <Settings2 size={16} />
              </button>
            ) : (
              <form className="profile-editor" onSubmit={saveProfile}>
              <div className="editor-heading">
                <div>
                  <p className="eyebrow blue">PROFILE SETTINGS</p>
                  <h3>Edit your channel</h3>
                </div>
                <Settings2 size={20} />
              </div>
              <label>
                Display name
                <input
                  value={editName}
                  onChange={e => setEditName(e.target.value)}
                  maxLength={60}
                  required
                />
              </label>
              <label>
                Username
                <input
                  value={editUsername}
                  onChange={e => setEditUsername(e.target.value)}
                  maxLength={24}
                  pattern="[A-Za-z0-9_]{3,24}"
                  required
                />
              </label>
              <label>
                Bio
                <textarea
                  value={editBio}
                  onChange={e => setEditBio(e.target.value)}
                  maxLength={160}
                  rows={3}
                  placeholder="A little about you…"
                />
              </label>
              <label className="privacy-toggle">
                <span>
                  <strong>Private account</strong>
                  <small>Only approved followers can see your posts.</small>
                </span>
                <input
                  type="checkbox"
                  checked={privateAccount}
                  onChange={e => setPrivateAccount(e.target.checked)}
                />
              </label>
              <button className="primary-btn" disabled={savingProfile}>
                {savingProfile ? 'Saving…' : 'Save profile'} <Check size={16} />
              </button>
              </form>
            )}
            {incomingRequests.length > 0 && (
              <div className="requests-panel">
                <h3>Follow requests</h3>
                {incomingRequests.map(request => (
                  <div className="request-row" key={request.id}>
                    <Avatar profile={request.profiles} size="sm" />
                    <span>@{request.profiles?.username || 'member'}</span>
                    <button
                      className="accept-btn"
                      onClick={() => acceptRequest(request.id)}
                    >
                      Accept
                    </button>
                    <button
                      className="decline-btn"
                      onClick={() => rejectRequest(request.id)}
                    >
                      Decline
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="profile-posts-heading">
              <h3>Your posts</h3>
              <span>
                {posts.filter(post => post.user_id === profile.id).length}{' '}
                published
              </span>
            </div>
            {posts
              .filter(post => post.user_id === profile.id)
              .map(post => (
                <PostCard
                  key={post.id}
                  post={post}
                  currentUserId={user.id}
                  onLike={toggleLike}
                  onSave={toggleSave}
                  onComment={addComment}
                  onReport={reportPost}
                  onOpenProfile={() => setTab('profile')}
                />
              ))}
          </section>
        )}

        {tab === 'saved' && (
          <section className="content-section">
            <div className="section-intro">
              <p className="eyebrow blue">YOUR PERSONAL COLLECTION</p>
              <h2>Saved for later.</h2>
              <p className="muted">Posts you bookmark stay here.</p>
            </div>
            {visiblePosts.length ? (
              <div className="feed-list">
                {visiblePosts.map(post => (
                  <PostCard
                    key={post.id}
                    post={post}
                    currentUserId={user.id}
                    onLike={toggleLike}
                    onSave={toggleSave}
                    onComment={addComment}
                    onReport={reportPost}
                    onOpenProfile={() => setTab('discover')}
                  />
                ))}
              </div>
            ) : (
              <div className="empty-state">
                <div className="empty-icon">
                  <Bookmark size={24} />
                </div>
                <h3>Your collection starts here.</h3>
                <p>Save posts you want to come back to.</p>
                <button
                  className="secondary-btn"
                  onClick={() => setTab('home')}
                >
                  Explore the feed
                </button>
              </div>
            )}
          </section>
        )}

        {tab === 'notifications' && (
          <section className="content-section">
            <div className="section-intro">
              <p className="eyebrow blue">STAY IN THE LOOP</p>
              <h2>Your activity.</h2>
              <p className="muted">Follow requests and account activity.</p>
            </div>
            {incomingRequests.length ? (
              <div className="requests-panel">
                <h3>People who want to follow you</h3>
                {incomingRequests.map(request => (
                  <div className="request-row" key={request.id}>
                    <Avatar profile={request.profiles} size="sm" />
                    <span>@{request.profiles?.username || 'member'}</span>
                    <button
                      className="accept-btn"
                      onClick={() => acceptRequest(request.id)}
                    >
                      Accept
                    </button>
                    <button
                      className="decline-btn"
                      onClick={() => rejectRequest(request.id)}
                    >
                      Decline
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="empty-state compact">
                <div className="empty-icon">
                  <Bell size={23} />
                </div>
                <h3>All caught up.</h3>
                <p>New activity will show up here.</p>
              </div>
            )}
          </section>
        )}

        {tab === 'inbox' && (
          <section className="content-section">
            <div className="section-intro">
              <p className="eyebrow blue">PRIVATE CONVERSATIONS</p>
              <h2>Your inbox.</h2>
              <p className="muted">
                Messaging is being prepared with privacy, blocking and
                message-request controls before it opens.
              </p>
            </div>
            <div className="empty-state compact">
              <div className="empty-icon">
                <MessageCircle size={24} />
              </div>
              <h3>Inbox is coming next.</h3>
              <p>
                We are prioritising safe account and community controls first.
              </p>
            </div>
          </section>
        )}
      </main>

      <aside className="right-rail">
        <div className="right-card profile-mini-card">          <div className="right-card-title">
            <span className="eyebrow">YOUR ACCOUNT</span>
            <button className="icon-button" onClick={() => setTab('profile')}>
              <Settings2 size={17} />
            </button>
          </div>
          <div className="right-profile">
            <Avatar profile={profile} size="md" />
            <div>
              <strong>{profile?.display_name || 'Your profile'}</strong>
              <small>@{profile?.username}</small>
            </div>
          </div>
          <div className="privacy-row">
            {profile?.is_private ? (
              <LockKeyhole size={14} />
            ) : (
              <Globe2 size={14} />
            )}{' '}
            {profile?.is_private
              ? 'Private by default'
              : 'Discoverable profile'}
          </div>
          <button
            className="outline-btn full-btn"
            onClick={() => setTab('profile')}
          >
            Edit profile
          </button>
        </div>
        <div className="right-card">
          <div className="right-card-title">
            <span className="eyebrow">POPPIT NOTES</span>
            <Sparkles size={17} />
          </div>
          <div className="note-item">
            <span className="note-number">01</span>
            <p>Start with a profile that feels like you.</p>
          </div>
          <div className="note-item">
            <span className="note-number">02</span>
            <p>Keep your community kind and respectful.</p>
          </div>
          <div className="note-item">
            <span className="note-number">03</span>
            <p>Private is the default. You choose what to share.</p>
          </div>
        </div>
        <div className="right-footer">
          POPPIT · A place for every point of view.
          <br />
          Community guidelines · Privacy · Help
        </div>
      </aside>

      <nav className="mobile-nav" aria-label="Main navigation">
        {navItems
          .filter(item =>
            ['home', 'discover', 'create', 'inbox', 'profile'].includes(item.id)
          )
          .map(item => {
            const Icon = item.icon;
            const isCreate = item.id === 'create';
            return (
              <button
                key={item.id}
                type="button"
                aria-label={isCreate ? 'Create a post' : item.label}
                aria-current={tab === item.id ? 'page' : undefined}
                className={[
                  'mobile-nav-item',
                  tab === item.id ? 'active' : '',
                  isCreate ? 'mobile-nav-create' : '',
                ].filter(Boolean).join(' ')}
                onClick={() => {
                  setTab(item.id);
                  setNotice('');
                  setErrorText('');
                }}
              >
                <span className={isCreate ? 'mobile-nav-create-icon' : 'mobile-nav-icon'}>
                  <Icon size={isCreate ? 25 : 21} strokeWidth={isCreate ? 2.5 : 1.9} />
                </span>
                <span>{isCreate ? 'Create' : item.label}</span>
              </button>
            );
          })}
      </nav>
    </div>
  );
}

export default App;
