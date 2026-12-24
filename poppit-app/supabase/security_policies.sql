-- Schema usage needed by the API roles.
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA storage TO authenticated, service_role;

-- POPPIT RLS policies and table grants, exported 2026-12-21.
-- Includes current public and storage policies. Review managed-schema prerequisites before restoring.

ALTER TABLE public.comments ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.follow_requests ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.follows ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.likes ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.post_media ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.posts ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.saved_posts ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.stories ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.user_blocks ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;

ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Comments are visible on readable posts" ON public.comments FOR SELECT TO public USING ((EXISTS ( SELECT 1
   FROM posts p
  WHERE (p.id = comments.post_id))));

CREATE POLICY "Users comment as themselves" ON public.comments FOR INSERT TO public WITH CHECK (((( SELECT auth.uid() AS uid) = user_id) AND (EXISTS ( SELECT 1
   FROM posts p
  WHERE (p.id = comments.post_id)))));

CREATE POLICY "Users delete their own comments" ON public.comments FOR DELETE TO public USING ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY "Users update their own comments" ON public.comments FOR UPDATE TO public USING ((( SELECT auth.uid() AS uid) = user_id)) WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY "Participants can view follow requests" ON public.follow_requests FOR SELECT TO public USING (((( SELECT auth.uid() AS uid) = requester_id) OR (( SELECT auth.uid() AS uid) = target_id)));

CREATE POLICY "Participants cancel or accept follow requests" ON public.follow_requests FOR UPDATE TO public USING ((( SELECT auth.uid() AS uid) = target_id)) WITH CHECK (((( SELECT auth.uid() AS uid) = target_id) AND (status = ANY (ARRAY['pending'::text, 'accepted'::text]))));

CREATE POLICY "Participants remove follow requests" ON public.follow_requests FOR DELETE TO public USING (((( SELECT auth.uid() AS uid) = requester_id) OR (( SELECT auth.uid() AS uid) = target_id)));

CREATE POLICY "Users request to follow private profiles" ON public.follow_requests FOR INSERT TO public WITH CHECK (((( SELECT auth.uid() AS uid) = requester_id) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.id = follow_requests.target_id) AND (p.is_private = true)))) AND (NOT (EXISTS ( SELECT 1
   FROM user_blocks b
  WHERE (((b.blocker_id = follow_requests.requester_id) AND (b.blocked_id = follow_requests.target_id)) OR ((b.blocker_id = follow_requests.target_id) AND (b.blocked_id = follow_requests.requester_id))))))));

CREATE POLICY "Follows are visible to participants" ON public.follows FOR SELECT TO public USING (((( SELECT auth.uid() AS uid) = follower_id) OR (( SELECT auth.uid() AS uid) = following_id)));

CREATE POLICY "Users follow as themselves" ON public.follows FOR INSERT TO public WITH CHECK (((( SELECT auth.uid() AS uid) = follower_id) AND (follower_id <> following_id) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.id = follows.following_id) AND (p.is_private = false)))) AND (NOT (EXISTS ( SELECT 1
   FROM user_blocks b
  WHERE (((b.blocker_id = follows.follower_id) AND (b.blocked_id = follows.following_id)) OR ((b.blocker_id = follows.following_id) AND (b.blocked_id = follows.follower_id))))))));

CREATE POLICY "Users unfollow as themselves" ON public.follows FOR DELETE TO public USING ((( SELECT auth.uid() AS uid) = follower_id));

CREATE POLICY "Likes are visible on readable posts" ON public.likes FOR SELECT TO public USING ((EXISTS ( SELECT 1
   FROM posts p
  WHERE (p.id = likes.post_id))));

CREATE POLICY "Users like as themselves" ON public.likes FOR INSERT TO public WITH CHECK (((( SELECT auth.uid() AS uid) = user_id) AND (EXISTS ( SELECT 1
   FROM posts p
  WHERE (p.id = likes.post_id)))));

CREATE POLICY "Users remove their own likes" ON public.likes FOR DELETE TO public USING ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY "Media follows post visibility" ON public.post_media FOR SELECT TO public USING ((EXISTS ( SELECT 1
   FROM posts p
  WHERE (p.id = post_media.post_id))));

CREATE POLICY "Users attach media to own posts" ON public.post_media FOR INSERT TO public WITH CHECK ((EXISTS ( SELECT 1
   FROM posts p
  WHERE ((p.id = post_media.post_id) AND (p.user_id = ( SELECT auth.uid() AS uid))))));

CREATE POLICY "Users delete media from own posts" ON public.post_media FOR DELETE TO public USING ((EXISTS ( SELECT 1
   FROM posts p
  WHERE ((p.id = post_media.post_id) AND (p.user_id = ( SELECT auth.uid() AS uid))))));

CREATE POLICY "Users create their own posts" ON public.posts FOR INSERT TO public WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY "Users delete their own posts" ON public.posts FOR DELETE TO public USING ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY "Users update their own posts" ON public.posts FOR UPDATE TO public USING ((( SELECT auth.uid() AS uid) = user_id)) WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY "Visible posts can be read" ON public.posts FOR SELECT TO public USING (((EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.id = posts.user_id) AND (((NOT p.is_private) AND (posts.visibility = 'public'::text)) OR (( SELECT auth.uid() AS uid) = p.id) OR (EXISTS ( SELECT 1
           FROM follows f
          WHERE ((f.follower_id = ( SELECT auth.uid() AS uid)) AND (f.following_id = p.id)))))))) AND (NOT (EXISTS ( SELECT 1
   FROM user_blocks b
  WHERE (((b.blocker_id = ( SELECT auth.uid() AS uid)) AND (b.blocked_id = posts.user_id)) OR ((b.blocker_id = posts.user_id) AND (b.blocked_id = ( SELECT auth.uid() AS uid)))))))));

CREATE POLICY "Profiles are visible according to account privacy" ON public.profiles FOR SELECT TO public USING (((NOT is_private) OR (( SELECT auth.uid() AS uid) = id) OR (EXISTS ( SELECT 1
   FROM follows f
  WHERE ((f.follower_id = ( SELECT auth.uid() AS uid)) AND (f.following_id = profiles.id))))));

CREATE POLICY "Users update their own profile" ON public.profiles FOR UPDATE TO public USING ((( SELECT auth.uid() AS uid) = id)) WITH CHECK ((( SELECT auth.uid() AS uid) = id));

CREATE POLICY "Users read their own reports" ON public.reports FOR SELECT TO public USING ((( SELECT auth.uid() AS uid) = reporter_id));

CREATE POLICY "Users submit reports" ON public.reports FOR INSERT TO public WITH CHECK ((( SELECT auth.uid() AS uid) = reporter_id));

CREATE POLICY "Users manage their saved posts" ON public.saved_posts FOR ALL TO public USING ((( SELECT auth.uid() AS uid) = user_id)) WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY stories_delete_own ON public.stories FOR DELETE TO authenticated USING ((user_id = auth.uid()));

CREATE POLICY stories_insert_own ON public.stories FOR INSERT TO authenticated WITH CHECK (((user_id = auth.uid()) AND (expires_at > created_at) AND (expires_at <= (created_at + '24:00:00'::interval))));

CREATE POLICY stories_select_visible ON public.stories FOR SELECT TO authenticated USING (((expires_at > now()) AND (NOT (EXISTS ( SELECT 1
   FROM user_blocks b
  WHERE (((b.blocker_id = auth.uid()) AND (b.blocked_id = stories.user_id)) OR ((b.blocker_id = stories.user_id) AND (b.blocked_id = auth.uid())))))) AND ((user_id = auth.uid()) OR ((audience = 'public'::text) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.id = stories.user_id) AND (p.is_private = false))))) OR (EXISTS ( SELECT 1
   FROM follows f
  WHERE ((f.follower_id = auth.uid()) AND (f.following_id = stories.user_id)))))));

CREATE POLICY stories_update_own ON public.stories FOR UPDATE TO authenticated USING ((user_id = auth.uid())) WITH CHECK (((user_id = auth.uid()) AND (expires_at > created_at) AND (expires_at <= (created_at + '24:00:00'::interval))));

CREATE POLICY "Users manage their own blocks" ON public.user_blocks FOR ALL TO public USING ((( SELECT auth.uid() AS uid) = blocker_id)) WITH CHECK (((( SELECT auth.uid() AS uid) = blocker_id) AND (blocker_id <> blocked_id)));

CREATE POLICY "Users read their settings" ON public.user_settings FOR SELECT TO public USING ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY "Users update their settings" ON public.user_settings FOR UPDATE TO public USING ((( SELECT auth.uid() AS uid) = user_id)) WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));

CREATE POLICY "Public avatar images are readable" ON storage.objects FOR SELECT TO public USING ((bucket_id = 'poppit-avatars'::text));

CREATE POLICY "Users delete media in their own folder" ON storage.objects FOR DELETE TO public USING (((bucket_id = 'poppit-media'::text) AND ((auth.uid())::text = split_part(name, '/'::text, 1))));

CREATE POLICY "Users delete their own avatars" ON storage.objects FOR DELETE TO public USING (((bucket_id = 'poppit-avatars'::text) AND ((auth.uid())::text = split_part(name, '/'::text, 1))));

CREATE POLICY "Users read media on posts they can view" ON storage.objects FOR SELECT TO public USING (((bucket_id = 'poppit-media'::text) AND (EXISTS ( SELECT 1
   FROM (post_media pm
     JOIN posts p ON ((p.id = pm.post_id)))
  WHERE (pm.storage_path = objects.name)))));

CREATE POLICY "Users update media in their own folder" ON storage.objects FOR UPDATE TO public USING (((bucket_id = 'poppit-media'::text) AND ((auth.uid())::text = split_part(name, '/'::text, 1)))) WITH CHECK (((bucket_id = 'poppit-media'::text) AND ((auth.uid())::text = split_part(name, '/'::text, 1))));

CREATE POLICY "Users update their own avatars" ON storage.objects FOR UPDATE TO public USING (((bucket_id = 'poppit-avatars'::text) AND ((auth.uid())::text = split_part(name, '/'::text, 1)))) WITH CHECK (((bucket_id = 'poppit-avatars'::text) AND ((auth.uid())::text = split_part(name, '/'::text, 1))));

CREATE POLICY "Users upload media to their own folder" ON storage.objects FOR INSERT TO public WITH CHECK (((bucket_id = 'poppit-media'::text) AND ((auth.uid())::text = split_part(name, '/'::text, 1))));

CREATE POLICY "Users upload their own avatars" ON storage.objects FOR INSERT TO public WITH CHECK (((bucket_id = 'poppit-avatars'::text) AND ((auth.uid())::text = split_part(name, '/'::text, 1))));

GRANT DELETE ON TABLE public.comments TO authenticated;

GRANT INSERT ON TABLE public.comments TO authenticated;

GRANT REFERENCES ON TABLE public.comments TO anon;

GRANT REFERENCES ON TABLE public.comments TO authenticated;

GRANT REFERENCES ON TABLE public.comments TO service_role;

GRANT SELECT ON TABLE public.comments TO anon;

GRANT SELECT ON TABLE public.comments TO authenticated;

GRANT TRIGGER ON TABLE public.comments TO anon;

GRANT TRIGGER ON TABLE public.comments TO authenticated;

GRANT TRIGGER ON TABLE public.comments TO service_role;

GRANT TRUNCATE ON TABLE public.comments TO anon;

GRANT TRUNCATE ON TABLE public.comments TO authenticated;

GRANT TRUNCATE ON TABLE public.comments TO service_role;

GRANT UPDATE ON TABLE public.comments TO authenticated;

GRANT DELETE ON TABLE public.follow_requests TO authenticated;

GRANT INSERT ON TABLE public.follow_requests TO authenticated;

GRANT REFERENCES ON TABLE public.follow_requests TO anon;

GRANT REFERENCES ON TABLE public.follow_requests TO authenticated;

GRANT REFERENCES ON TABLE public.follow_requests TO service_role;

GRANT SELECT ON TABLE public.follow_requests TO authenticated;

GRANT TRIGGER ON TABLE public.follow_requests TO anon;

GRANT TRIGGER ON TABLE public.follow_requests TO authenticated;

GRANT TRIGGER ON TABLE public.follow_requests TO service_role;

GRANT TRUNCATE ON TABLE public.follow_requests TO anon;

GRANT TRUNCATE ON TABLE public.follow_requests TO authenticated;

GRANT TRUNCATE ON TABLE public.follow_requests TO service_role;

GRANT UPDATE ON TABLE public.follow_requests TO authenticated;

GRANT DELETE ON TABLE public.follows TO authenticated;

GRANT INSERT ON TABLE public.follows TO authenticated;

GRANT REFERENCES ON TABLE public.follows TO anon;

GRANT REFERENCES ON TABLE public.follows TO authenticated;

GRANT REFERENCES ON TABLE public.follows TO service_role;

GRANT SELECT ON TABLE public.follows TO anon;

GRANT SELECT ON TABLE public.follows TO authenticated;

GRANT TRIGGER ON TABLE public.follows TO anon;

GRANT TRIGGER ON TABLE public.follows TO authenticated;

GRANT TRIGGER ON TABLE public.follows TO service_role;

GRANT TRUNCATE ON TABLE public.follows TO anon;

GRANT TRUNCATE ON TABLE public.follows TO authenticated;

GRANT TRUNCATE ON TABLE public.follows TO service_role;

GRANT DELETE ON TABLE public.likes TO authenticated;

GRANT INSERT ON TABLE public.likes TO authenticated;

GRANT REFERENCES ON TABLE public.likes TO anon;

GRANT REFERENCES ON TABLE public.likes TO authenticated;

GRANT REFERENCES ON TABLE public.likes TO service_role;

GRANT SELECT ON TABLE public.likes TO anon;

GRANT SELECT ON TABLE public.likes TO authenticated;

GRANT TRIGGER ON TABLE public.likes TO anon;

GRANT TRIGGER ON TABLE public.likes TO authenticated;

GRANT TRIGGER ON TABLE public.likes TO service_role;

GRANT TRUNCATE ON TABLE public.likes TO anon;

GRANT TRUNCATE ON TABLE public.likes TO authenticated;

GRANT TRUNCATE ON TABLE public.likes TO service_role;

GRANT DELETE ON TABLE public.post_media TO authenticated;

GRANT INSERT ON TABLE public.post_media TO authenticated;

GRANT REFERENCES ON TABLE public.post_media TO anon;

GRANT REFERENCES ON TABLE public.post_media TO authenticated;

GRANT REFERENCES ON TABLE public.post_media TO service_role;

GRANT SELECT ON TABLE public.post_media TO anon;

GRANT SELECT ON TABLE public.post_media TO authenticated;

GRANT TRIGGER ON TABLE public.post_media TO anon;

GRANT TRIGGER ON TABLE public.post_media TO authenticated;

GRANT TRIGGER ON TABLE public.post_media TO service_role;

GRANT TRUNCATE ON TABLE public.post_media TO anon;

GRANT TRUNCATE ON TABLE public.post_media TO authenticated;

GRANT TRUNCATE ON TABLE public.post_media TO service_role;

GRANT DELETE ON TABLE public.posts TO authenticated;

GRANT INSERT ON TABLE public.posts TO authenticated;

GRANT REFERENCES ON TABLE public.posts TO anon;

GRANT REFERENCES ON TABLE public.posts TO authenticated;

GRANT REFERENCES ON TABLE public.posts TO service_role;

GRANT SELECT ON TABLE public.posts TO anon;

GRANT SELECT ON TABLE public.posts TO authenticated;

GRANT TRIGGER ON TABLE public.posts TO anon;

GRANT TRIGGER ON TABLE public.posts TO authenticated;

GRANT TRIGGER ON TABLE public.posts TO service_role;

GRANT TRUNCATE ON TABLE public.posts TO anon;

GRANT TRUNCATE ON TABLE public.posts TO authenticated;

GRANT TRUNCATE ON TABLE public.posts TO service_role;

GRANT UPDATE ON TABLE public.posts TO authenticated;

GRANT DELETE ON TABLE public.profiles TO authenticated;

GRANT INSERT ON TABLE public.profiles TO authenticated;

GRANT REFERENCES ON TABLE public.profiles TO anon;

GRANT REFERENCES ON TABLE public.profiles TO authenticated;

GRANT REFERENCES ON TABLE public.profiles TO service_role;

GRANT SELECT ON TABLE public.profiles TO anon;

GRANT SELECT ON TABLE public.profiles TO authenticated;

GRANT TRIGGER ON TABLE public.profiles TO anon;

GRANT TRIGGER ON TABLE public.profiles TO authenticated;

GRANT TRIGGER ON TABLE public.profiles TO service_role;

GRANT TRUNCATE ON TABLE public.profiles TO anon;

GRANT TRUNCATE ON TABLE public.profiles TO authenticated;

GRANT TRUNCATE ON TABLE public.profiles TO service_role;

GRANT UPDATE ON TABLE public.profiles TO authenticated;

GRANT INSERT ON TABLE public.reports TO authenticated;

GRANT REFERENCES ON TABLE public.reports TO anon;

GRANT REFERENCES ON TABLE public.reports TO authenticated;

GRANT REFERENCES ON TABLE public.reports TO service_role;

GRANT SELECT ON TABLE public.reports TO authenticated;

GRANT TRIGGER ON TABLE public.reports TO anon;

GRANT TRIGGER ON TABLE public.reports TO authenticated;

GRANT TRIGGER ON TABLE public.reports TO service_role;

GRANT TRUNCATE ON TABLE public.reports TO anon;

GRANT TRUNCATE ON TABLE public.reports TO authenticated;

GRANT TRUNCATE ON TABLE public.reports TO service_role;

GRANT DELETE ON TABLE public.saved_posts TO authenticated;

GRANT INSERT ON TABLE public.saved_posts TO authenticated;

GRANT REFERENCES ON TABLE public.saved_posts TO anon;

GRANT REFERENCES ON TABLE public.saved_posts TO authenticated;

GRANT REFERENCES ON TABLE public.saved_posts TO service_role;

GRANT SELECT ON TABLE public.saved_posts TO authenticated;

GRANT TRIGGER ON TABLE public.saved_posts TO anon;

GRANT TRIGGER ON TABLE public.saved_posts TO authenticated;

GRANT TRIGGER ON TABLE public.saved_posts TO service_role;

GRANT TRUNCATE ON TABLE public.saved_posts TO anon;

GRANT TRUNCATE ON TABLE public.saved_posts TO authenticated;

GRANT TRUNCATE ON TABLE public.saved_posts TO service_role;

GRANT REFERENCES ON TABLE public.stories TO anon;

GRANT REFERENCES ON TABLE public.stories TO authenticated;

GRANT REFERENCES ON TABLE public.stories TO service_role;

GRANT SELECT ON TABLE public.stories TO authenticated;

GRANT TRIGGER ON TABLE public.stories TO anon;

GRANT TRIGGER ON TABLE public.stories TO authenticated;

GRANT TRIGGER ON TABLE public.stories TO service_role;

GRANT TRUNCATE ON TABLE public.stories TO anon;

GRANT TRUNCATE ON TABLE public.stories TO authenticated;

GRANT TRUNCATE ON TABLE public.stories TO service_role;

GRANT DELETE ON TABLE public.user_blocks TO authenticated;

GRANT INSERT ON TABLE public.user_blocks TO authenticated;

GRANT REFERENCES ON TABLE public.user_blocks TO anon;

GRANT REFERENCES ON TABLE public.user_blocks TO authenticated;

GRANT REFERENCES ON TABLE public.user_blocks TO service_role;

GRANT SELECT ON TABLE public.user_blocks TO anon;

GRANT SELECT ON TABLE public.user_blocks TO authenticated;

GRANT TRIGGER ON TABLE public.user_blocks TO anon;

GRANT TRIGGER ON TABLE public.user_blocks TO authenticated;

GRANT TRIGGER ON TABLE public.user_blocks TO service_role;

GRANT TRUNCATE ON TABLE public.user_blocks TO anon;

GRANT TRUNCATE ON TABLE public.user_blocks TO authenticated;

GRANT TRUNCATE ON TABLE public.user_blocks TO service_role;

GRANT UPDATE ON TABLE public.user_blocks TO authenticated;

GRANT REFERENCES ON TABLE public.user_settings TO anon;

GRANT REFERENCES ON TABLE public.user_settings TO authenticated;

GRANT REFERENCES ON TABLE public.user_settings TO service_role;

GRANT SELECT ON TABLE public.user_settings TO authenticated;

GRANT TRIGGER ON TABLE public.user_settings TO anon;

GRANT TRIGGER ON TABLE public.user_settings TO authenticated;

GRANT TRIGGER ON TABLE public.user_settings TO service_role;

GRANT TRUNCATE ON TABLE public.user_settings TO anon;

GRANT TRUNCATE ON TABLE public.user_settings TO authenticated;

GRANT TRUNCATE ON TABLE public.user_settings TO service_role;

GRANT UPDATE ON TABLE public.user_settings TO authenticated;

GRANT DELETE ON TABLE storage.bucket_lifecycle_states TO service_role;

GRANT INSERT ON TABLE storage.bucket_lifecycle_states TO service_role;

GRANT REFERENCES ON TABLE storage.bucket_lifecycle_states TO service_role;

GRANT SELECT ON TABLE storage.bucket_lifecycle_states TO service_role;

GRANT TRIGGER ON TABLE storage.bucket_lifecycle_states TO service_role;

GRANT TRUNCATE ON TABLE storage.bucket_lifecycle_states TO service_role;

GRANT UPDATE ON TABLE storage.bucket_lifecycle_states TO service_role;

GRANT DELETE ON TABLE storage.buckets TO anon;

GRANT DELETE ON TABLE storage.buckets TO authenticated;

GRANT DELETE ON TABLE storage.buckets TO service_role;

GRANT INSERT ON TABLE storage.buckets TO anon;

GRANT INSERT ON TABLE storage.buckets TO authenticated;

GRANT INSERT ON TABLE storage.buckets TO service_role;

GRANT REFERENCES ON TABLE storage.buckets TO service_role;

GRANT SELECT ON TABLE storage.buckets TO anon;

GRANT SELECT ON TABLE storage.buckets TO authenticated;

GRANT SELECT ON TABLE storage.buckets TO service_role;

GRANT TRIGGER ON TABLE storage.buckets TO service_role;

GRANT TRUNCATE ON TABLE storage.buckets TO service_role;

GRANT UPDATE ON TABLE storage.buckets TO anon;

GRANT UPDATE ON TABLE storage.buckets TO authenticated;

GRANT UPDATE ON TABLE storage.buckets TO service_role;

GRANT DELETE ON TABLE storage.buckets_analytics TO anon;

GRANT DELETE ON TABLE storage.buckets_analytics TO authenticated;

GRANT DELETE ON TABLE storage.buckets_analytics TO service_role;

GRANT INSERT ON TABLE storage.buckets_analytics TO anon;

GRANT INSERT ON TABLE storage.buckets_analytics TO authenticated;

GRANT INSERT ON TABLE storage.buckets_analytics TO service_role;

GRANT REFERENCES ON TABLE storage.buckets_analytics TO service_role;

GRANT SELECT ON TABLE storage.buckets_analytics TO anon;

GRANT SELECT ON TABLE storage.buckets_analytics TO authenticated;

GRANT SELECT ON TABLE storage.buckets_analytics TO service_role;

GRANT TRIGGER ON TABLE storage.buckets_analytics TO service_role;

GRANT TRUNCATE ON TABLE storage.buckets_analytics TO service_role;

GRANT UPDATE ON TABLE storage.buckets_analytics TO anon;

GRANT UPDATE ON TABLE storage.buckets_analytics TO authenticated;

GRANT UPDATE ON TABLE storage.buckets_analytics TO service_role;

GRANT SELECT ON TABLE storage.buckets_vectors TO anon;

GRANT SELECT ON TABLE storage.buckets_vectors TO authenticated;

GRANT SELECT ON TABLE storage.buckets_vectors TO service_role;

GRANT DELETE ON TABLE storage.lifecycle_abandoned_artifacts TO service_role;

GRANT INSERT ON TABLE storage.lifecycle_abandoned_artifacts TO service_role;

GRANT REFERENCES ON TABLE storage.lifecycle_abandoned_artifacts TO service_role;

GRANT SELECT ON TABLE storage.lifecycle_abandoned_artifacts TO service_role;

GRANT TRIGGER ON TABLE storage.lifecycle_abandoned_artifacts TO service_role;

GRANT TRUNCATE ON TABLE storage.lifecycle_abandoned_artifacts TO service_role;

GRANT UPDATE ON TABLE storage.lifecycle_abandoned_artifacts TO service_role;

GRANT DELETE ON TABLE storage.objects TO anon;

GRANT DELETE ON TABLE storage.objects TO anon;

GRANT DELETE ON TABLE storage.objects TO authenticated;

GRANT DELETE ON TABLE storage.objects TO authenticated;

GRANT DELETE ON TABLE storage.objects TO service_role;

GRANT INSERT ON TABLE storage.objects TO anon;

GRANT INSERT ON TABLE storage.objects TO anon;

GRANT INSERT ON TABLE storage.objects TO authenticated;

GRANT INSERT ON TABLE storage.objects TO authenticated;

GRANT INSERT ON TABLE storage.objects TO service_role;

GRANT REFERENCES ON TABLE storage.objects TO service_role;

GRANT SELECT ON TABLE storage.objects TO anon;

GRANT SELECT ON TABLE storage.objects TO anon;

GRANT SELECT ON TABLE storage.objects TO authenticated;

GRANT SELECT ON TABLE storage.objects TO authenticated;

GRANT SELECT ON TABLE storage.objects TO service_role;

GRANT TRIGGER ON TABLE storage.objects TO service_role;

GRANT TRUNCATE ON TABLE storage.objects TO service_role;

GRANT UPDATE ON TABLE storage.objects TO anon;

GRANT UPDATE ON TABLE storage.objects TO anon;

GRANT UPDATE ON TABLE storage.objects TO authenticated;

GRANT UPDATE ON TABLE storage.objects TO authenticated;

GRANT UPDATE ON TABLE storage.objects TO service_role;

GRANT DELETE ON TABLE storage.s3_multipart_uploads TO service_role;

GRANT INSERT ON TABLE storage.s3_multipart_uploads TO service_role;

GRANT REFERENCES ON TABLE storage.s3_multipart_uploads TO service_role;

GRANT SELECT ON TABLE storage.s3_multipart_uploads TO anon;

GRANT SELECT ON TABLE storage.s3_multipart_uploads TO authenticated;

GRANT SELECT ON TABLE storage.s3_multipart_uploads TO service_role;

GRANT TRIGGER ON TABLE storage.s3_multipart_uploads TO service_role;

GRANT TRUNCATE ON TABLE storage.s3_multipart_uploads TO service_role;

GRANT UPDATE ON TABLE storage.s3_multipart_uploads TO service_role;

GRANT DELETE ON TABLE storage.s3_multipart_uploads_parts TO service_role;

GRANT INSERT ON TABLE storage.s3_multipart_uploads_parts TO service_role;

GRANT REFERENCES ON TABLE storage.s3_multipart_uploads_parts TO service_role;

GRANT SELECT ON TABLE storage.s3_multipart_uploads_parts TO anon;

GRANT SELECT ON TABLE storage.s3_multipart_uploads_parts TO authenticated;

GRANT SELECT ON TABLE storage.s3_multipart_uploads_parts TO service_role;

GRANT TRIGGER ON TABLE storage.s3_multipart_uploads_parts TO service_role;

GRANT TRUNCATE ON TABLE storage.s3_multipart_uploads_parts TO service_role;

GRANT UPDATE ON TABLE storage.s3_multipart_uploads_parts TO service_role;

GRANT SELECT ON TABLE storage.vector_indexes TO anon;

GRANT SELECT ON TABLE storage.vector_indexes TO authenticated;

GRANT SELECT ON TABLE storage.vector_indexes TO service_role;
