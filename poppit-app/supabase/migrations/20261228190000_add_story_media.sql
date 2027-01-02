-- Add media support to Stories while preserving the existing text/sticker format.
alter table public.stories
  add column if not exists media_path text,
  add column if not exists media_type text;

alter table public.stories
  drop constraint if exists stories_content_check,
  add constraint stories_content_check
    check (char_length(btrim(content)) <= 500),
  drop constraint if exists stories_media_type_check,
  add constraint stories_media_type_check
    check (media_type is null or media_type in ('image', 'video')),
  add constraint stories_media_pair_check
    check (
      (media_path is null and media_type is null)
      or (media_path is not null and media_type is not null)
    );

create index if not exists stories_media_path_idx
  on public.stories (media_path)
  where media_path is not null;
