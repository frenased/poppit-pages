-- Allow Backblaze B2 as a media provider without changing existing Supabase rows.
ALTER TABLE public.post_media
  DROP CONSTRAINT IF EXISTS post_media_storage_provider_check;

ALTER TABLE public.post_media
  ADD CONSTRAINT post_media_storage_provider_check
  CHECK (storage_provider = ANY (ARRAY['supabase'::text, 'r2'::text, 'b2'::text]));
