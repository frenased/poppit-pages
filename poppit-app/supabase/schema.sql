-- POPPIT Supabase schema snapshot, exported 2026-12-21.
-- Schema objects only; no user records or credentials. Restore into a fresh Supabase project.

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA extensions;

CREATE TABLE public.comments (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  post_id uuid NOT NULL,
  user_id uuid NOT NULL,
  body text NOT NULL,
  created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
  updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE TABLE public.follow_requests (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  requester_id uuid NOT NULL,
  target_id uuid NOT NULL,
  status text DEFAULT 'pending'::text NOT NULL,
  created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE TABLE public.follows (
  follower_id uuid NOT NULL,
  following_id uuid NOT NULL,
  created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE TABLE public.likes (
  user_id uuid NOT NULL,
  post_id uuid NOT NULL,
  created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE TABLE public.post_media (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  post_id uuid NOT NULL,
  storage_path text NOT NULL,
  media_type text NOT NULL,
  "position" integer DEFAULT 0 NOT NULL,
  alt_text text DEFAULT ''::text NOT NULL,
  duration_seconds numeric(8,2),
  created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
  storage_provider text DEFAULT 'supabase'::text NOT NULL,
  storage_bucket text DEFAULT 'poppit-media'::text NOT NULL
);

CREATE TABLE public.posts (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid NOT NULL,
  caption text DEFAULT ''::text NOT NULL,
  post_type text DEFAULT 'text'::text NOT NULL,
  visibility text DEFAULT 'public'::text NOT NULL,
  created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
  updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE TABLE public.profiles (
  id uuid NOT NULL,
  username text NOT NULL,
  display_name text DEFAULT ''::text NOT NULL,
  bio text DEFAULT ''::text NOT NULL,
  avatar_url text,
  is_private boolean DEFAULT true NOT NULL,
  created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
  updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE TABLE public.reports (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  reporter_id uuid NOT NULL,
  reported_user_id uuid,
  post_id uuid,
  reason text NOT NULL,
  details text DEFAULT ''::text NOT NULL,
  status text DEFAULT 'open'::text NOT NULL,
  created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE TABLE public.saved_posts (
  user_id uuid NOT NULL,
  post_id uuid NOT NULL,
  created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE TABLE public.stories (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid NOT NULL,
  content text NOT NULL,
  audience text DEFAULT 'followers'::text NOT NULL,
  created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
  expires_at timestamp with time zone DEFAULT (timezone('utc'::text, now()) + '24:00:00'::interval) NOT NULL
);

CREATE TABLE public.user_blocks (
  blocker_id uuid NOT NULL,
  blocked_id uuid NOT NULL,
  created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE TABLE public.user_settings (
  user_id uuid NOT NULL,
  language text DEFAULT 'en'::text NOT NULL,
  low_data_mode boolean DEFAULT false NOT NULL,
  push_enabled boolean DEFAULT true NOT NULL,
  updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);

ALTER TABLE public.comments ADD CONSTRAINT comments_pkey PRIMARY KEY (id);

ALTER TABLE public.comments ADD CONSTRAINT comments_user_id_fkey FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE;

ALTER TABLE public.comments ADD CONSTRAINT comments_post_id_fkey FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE;

ALTER TABLE public.comments ADD CONSTRAINT comment_length CHECK (((char_length(body) >= 1) AND (char_length(body) <= 1000)));

ALTER TABLE public.follow_requests ADD CONSTRAINT follow_requests_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'accepted'::text])));

ALTER TABLE public.follow_requests ADD CONSTRAINT follow_requests_target_id_fkey FOREIGN KEY (target_id) REFERENCES profiles(id) ON DELETE CASCADE;

ALTER TABLE public.follow_requests ADD CONSTRAINT follow_requests_requester_id_fkey FOREIGN KEY (requester_id) REFERENCES profiles(id) ON DELETE CASCADE;

ALTER TABLE public.follow_requests ADD CONSTRAINT follow_requests_requester_id_target_id_key UNIQUE (requester_id, target_id);

ALTER TABLE public.follow_requests ADD CONSTRAINT follow_requests_pkey PRIMARY KEY (id);

ALTER TABLE public.follow_requests ADD CONSTRAINT follow_requests_check CHECK ((requester_id <> target_id));

ALTER TABLE public.follows ADD CONSTRAINT follows_pkey PRIMARY KEY (follower_id, following_id);

ALTER TABLE public.follows ADD CONSTRAINT no_self_follow CHECK ((follower_id <> following_id));

ALTER TABLE public.follows ADD CONSTRAINT follows_following_id_fkey FOREIGN KEY (following_id) REFERENCES profiles(id) ON DELETE CASCADE;

ALTER TABLE public.follows ADD CONSTRAINT follows_follower_id_fkey FOREIGN KEY (follower_id) REFERENCES profiles(id) ON DELETE CASCADE;

ALTER TABLE public.likes ADD CONSTRAINT likes_user_id_fkey FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE;

ALTER TABLE public.likes ADD CONSTRAINT likes_post_id_fkey FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE;

ALTER TABLE public.likes ADD CONSTRAINT likes_pkey PRIMARY KEY (user_id, post_id);

ALTER TABLE public.post_media ADD CONSTRAINT post_media_post_id_fkey FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE;

ALTER TABLE public.post_media ADD CONSTRAINT post_media_pkey PRIMARY KEY (id);

ALTER TABLE public.post_media ADD CONSTRAINT post_media_position_check CHECK (("position" >= 0));

ALTER TABLE public.post_media ADD CONSTRAINT post_media_media_type_check CHECK ((media_type = ANY (ARRAY['image'::text, 'video'::text])));

ALTER TABLE public.post_media ADD CONSTRAINT post_media_storage_provider_check CHECK ((storage_provider = ANY (ARRAY['supabase'::text, 'r2'::text])));

ALTER TABLE public.post_media ADD CONSTRAINT post_media_storage_path_key UNIQUE (storage_path);

ALTER TABLE public.posts ADD CONSTRAINT posts_visibility_check CHECK ((visibility = ANY (ARRAY['public'::text, 'followers'::text])));

ALTER TABLE public.posts ADD CONSTRAINT posts_pkey PRIMARY KEY (id);

ALTER TABLE public.posts ADD CONSTRAINT posts_user_id_fkey FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE;

ALTER TABLE public.posts ADD CONSTRAINT posts_post_type_check CHECK ((post_type = ANY (ARRAY['text'::text, 'photo'::text, 'video'::text])));

ALTER TABLE public.posts ADD CONSTRAINT caption_length CHECK ((char_length(caption) <= 2200));

ALTER TABLE public.profiles ADD CONSTRAINT display_name_length CHECK ((char_length(display_name) <= 60));

ALTER TABLE public.profiles ADD CONSTRAINT profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE public.profiles ADD CONSTRAINT profiles_username_key UNIQUE (username);

ALTER TABLE public.profiles ADD CONSTRAINT username_format CHECK ((username ~ '^[a-zA-Z0-9_]{3,24}$'::text));

ALTER TABLE public.profiles ADD CONSTRAINT profiles_pkey PRIMARY KEY (id);

ALTER TABLE public.profiles ADD CONSTRAINT bio_length CHECK ((char_length(bio) <= 160));

ALTER TABLE public.reports ADD CONSTRAINT reports_post_id_fkey FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE SET NULL;

ALTER TABLE public.reports ADD CONSTRAINT reports_reason_check CHECK ((reason = ANY (ARRAY['spam'::text, 'harassment'::text, 'hate'::text, 'sexual_content'::text, 'violence'::text, 'misinformation'::text, 'other'::text])));

ALTER TABLE public.reports ADD CONSTRAINT reports_status_check CHECK ((status = ANY (ARRAY['open'::text, 'reviewing'::text, 'resolved'::text, 'dismissed'::text])));

ALTER TABLE public.reports ADD CONSTRAINT report_target_required CHECK (((reported_user_id IS NOT NULL) OR (post_id IS NOT NULL)));

ALTER TABLE public.reports ADD CONSTRAINT report_details_length CHECK ((char_length(details) <= 1000));

ALTER TABLE public.reports ADD CONSTRAINT reports_pkey PRIMARY KEY (id);

ALTER TABLE public.reports ADD CONSTRAINT reports_reporter_id_fkey FOREIGN KEY (reporter_id) REFERENCES profiles(id) ON DELETE CASCADE;

ALTER TABLE public.reports ADD CONSTRAINT reports_reported_user_id_fkey FOREIGN KEY (reported_user_id) REFERENCES profiles(id) ON DELETE SET NULL;

ALTER TABLE public.saved_posts ADD CONSTRAINT saved_posts_post_id_fkey FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE;

ALTER TABLE public.saved_posts ADD CONSTRAINT saved_posts_user_id_fkey FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE;

ALTER TABLE public.saved_posts ADD CONSTRAINT saved_posts_pkey PRIMARY KEY (user_id, post_id);

ALTER TABLE public.stories ADD CONSTRAINT stories_user_id_fkey FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE;

ALTER TABLE public.stories ADD CONSTRAINT stories_pkey PRIMARY KEY (id);

ALTER TABLE public.stories ADD CONSTRAINT stories_content_check CHECK (((char_length(btrim(content)) >= 1) AND (char_length(btrim(content)) <= 500)));

ALTER TABLE public.stories ADD CONSTRAINT stories_audience_check CHECK ((audience = ANY (ARRAY['public'::text, 'followers'::text])));

ALTER TABLE public.user_blocks ADD CONSTRAINT user_blocks_blocker_id_fkey FOREIGN KEY (blocker_id) REFERENCES profiles(id) ON DELETE CASCADE;

ALTER TABLE public.user_blocks ADD CONSTRAINT user_blocks_blocked_id_fkey FOREIGN KEY (blocked_id) REFERENCES profiles(id) ON DELETE CASCADE;

ALTER TABLE public.user_blocks ADD CONSTRAINT user_blocks_pkey PRIMARY KEY (blocker_id, blocked_id);

ALTER TABLE public.user_blocks ADD CONSTRAINT no_self_block CHECK ((blocker_id <> blocked_id));

ALTER TABLE public.user_settings ADD CONSTRAINT user_settings_user_id_fkey FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE;

ALTER TABLE public.user_settings ADD CONSTRAINT user_settings_pkey PRIMARY KEY (user_id);

CREATE INDEX comments_user_id_idx ON public.comments USING btree (user_id);

CREATE INDEX comments_post_created_idx ON public.comments USING btree (post_id, created_at);

CREATE INDEX follow_requests_target_id_idx ON public.follow_requests USING btree (target_id);

CREATE INDEX follows_following_idx ON public.follows USING btree (following_id);

CREATE INDEX likes_post_idx ON public.likes USING btree (post_id);

CREATE INDEX post_media_post_position_idx ON public.post_media USING btree (post_id, "position");

CREATE INDEX posts_created_idx ON public.posts USING btree (created_at DESC);

CREATE INDEX posts_user_created_idx ON public.posts USING btree (user_id, created_at DESC);

CREATE INDEX reports_post_id_idx ON public.reports USING btree (post_id);

CREATE INDEX reports_reported_user_id_idx ON public.reports USING btree (reported_user_id);

CREATE INDEX reports_reporter_id_idx ON public.reports USING btree (reporter_id);

CREATE INDEX saved_posts_post_id_idx ON public.saved_posts USING btree (post_id);

CREATE INDEX stories_user_created_idx ON public.stories USING btree (user_id, created_at DESC);

CREATE INDEX stories_expiry_idx ON public.stories USING btree (expires_at);

CREATE INDEX user_blocks_blocked_id_idx ON public.user_blocks USING btree (blocked_id);

CREATE OR REPLACE FUNCTION public.apply_accepted_follow_request()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if old.status = 'pending' and new.status = 'accepted' then
    insert into public.follows (follower_id, following_id)
    values (new.requester_id, new.target_id)
    on conflict do nothing;
  end if;
  return new;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  base_name text;
  final_name text;
  suffix text;
  safe_display_name text;
begin
  base_name := lower(coalesce(new.raw_user_meta_data ->> 'username', split_part(coalesce(new.email, ''), '@', 1)));
  base_name := regexp_replace(base_name, '[^a-z0-9_]', '', 'g');
  base_name := left(base_name, 15);
  if char_length(base_name) < 3 then
    base_name := 'user';
  end if;

  safe_display_name := left(trim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), 60);

  loop
    suffix := substr(md5(new.id::text || clock_timestamp()::text || random()::text), 1, 8);
    final_name := base_name || '_' || suffix;
    exit when not exists (select 1 from public.profiles where username = final_name);
  end loop;

  insert into public.profiles (id, username, display_name, is_private)
  values (new.id, final_name, safe_display_name, true);

  insert into public.user_settings (user_id) values (new.id);
  return new;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.set_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$function$
;

CREATE TRIGGER comments_updated_at BEFORE UPDATE ON comments FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER follow_request_accepted AFTER UPDATE OF status ON follow_requests FOR EACH ROW EXECUTE FUNCTION apply_accepted_follow_request();

CREATE TRIGGER posts_updated_at BEFORE UPDATE ON posts FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER profiles_updated_at BEFORE UPDATE ON profiles FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER user_settings_updated_at BEFORE UPDATE ON user_settings FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- App-owned trigger on Supabase Auth users; the auth.users table is Supabase-managed.
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
