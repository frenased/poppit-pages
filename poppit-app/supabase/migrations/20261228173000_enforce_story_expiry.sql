-- Story lifetime is measured from the database publication timestamp.
-- The trigger prevents clients from extending or resetting a Story's lifetime.
create or replace function public.enforce_story_24_hour_expiry()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := statement_timestamp();
    new.expires_at := new.created_at + interval '24 hours';
  else
    new.created_at := old.created_at;
    new.expires_at := old.created_at + interval '24 hours';
  end if;
  return new;
end;
$$;

drop trigger if exists stories_enforce_24_hour_expiry on public.stories;
create trigger stories_enforce_24_hour_expiry
before insert or update on public.stories
for each row execute function public.enforce_story_24_hour_expiry();

drop policy if exists stories_select_visible on public.stories;
create policy stories_select_visible
on public.stories
for select
to authenticated
using (
  expires_at > statement_timestamp()
  and not exists (
    select 1 from public.user_blocks b
    where (b.blocker_id = (select auth.uid()) and b.blocked_id = stories.user_id)
       or (b.blocker_id = stories.user_id and b.blocked_id = (select auth.uid()))
  )
  and (
    user_id = (select auth.uid())
    or (
      audience = 'public'
      and exists (
        select 1 from public.profiles p
        where p.id = stories.user_id and p.is_private = false
      )
    )
    or exists (
      select 1 from public.follows f
      where f.follower_id = (select auth.uid())
        and f.following_id = stories.user_id
    )
  )
);
