# POPPIT quality assurance

Last reviewed: 2027-01-02

## Automated checks

The GitHub Actions workflow `POPPIT quality checks` runs:

1. `npm ci` using the committed lockfile.
2. `npm run typecheck`.
3. `npm run build`.

Evidence:
- Commit `d480e2bf534f45e16663ee16e31d6bfd53354617`, GitHub Actions run #14: `npm ci`, TypeScript validation, and production build all passed.
- The baseline run on `main` failed before build because `VideoTrimEditor.tsx` had a missing closing parenthesis in the filmstrip JSX. That defect was fixed in the working branch.
- The B2-only new-post upload change is included in the successful run.
- Latest branch head `854c0f883284423f8aee2232d4a00d98727d7080`: GitHub Actions run #25 (pull request) and run #24 (push) both completed successfully. The latest run passed dependency installation, TypeScript validation, and the production build. Run #25: https://github.com/frenased/poppit-pages/actions/runs/53273699659.
- Following the production-preparation documentation update, GitHub Actions run #27 also passed dependency installation, TypeScript validation, and the production build on commit `0dadcd976c94cf627367c240b46057c71236612c`. Run #27: https://github.com/frenased/poppit-pages/actions/runs/53274062979.

## Interface changes in the current branch

- The home feed now has working `For you` and `Following` filters. The Following view includes the signed-in user's own posts and posts from followed accounts, with a dedicated empty state when there is nothing to show.
- POPPIT display headings and wordmark typography use Syne, while DM Sans remains the body typeface.
- These are source-level changes only; visual review across real mobile devices and desktop browsers is still outstanding.

## Architecture verified from source

- Supabase is the authentication and database service.
- New post media uploads request a short-lived signed PUT URL from the `poppit-api` Edge Function and upload directly to Backblaze B2.
- Existing posts can still be read from legacy Supabase Storage or B2 according to their `storage_provider`.
- New photo/video Stories use the same B2 signed-upload route.
- B2 Story downloads are authorized against an unexpired Story row through the user's Supabase RLS context.
- Story expiry remains database-enforced at 24 hours.

## Manual tests still required

These require a real signed-in browser session and a real B2 bucket. They have not been represented as passed:

- Publish and play a photo post from B2.
- Publish and play a video post from B2, including an iPhone MOV source.
- Confirm a B2 upload failure is shown clearly and does not create a broken post.
- Publish a photo Story and a video Story; verify playback on iOS Safari and desktop.
- Verify next/previous navigation, keyboard navigation, video progress, and automatic expiry.
- Confirm expired Story media cannot be reopened through a saved link.
- Confirm public/follower-only Story visibility and block rules.
- Confirm deleting a Story removes its B2 object.
- Export a trimmed video and play the resulting MP4 with audio.
- Export a photo with emoji stickers, animated GIF stickers, and music; verify the MP4 plays correctly and the selected volume is respected.
- Verify output files remain within the 100 MB media limit.

## Known unfinished editor details

- The video editor's Effects control is still disabled.
- Cover-frame selection currently changes the preview position; a separate persisted thumbnail/cover asset is not yet implemented.
- Profile avatars continue to use Supabase Storage; B2 is the target for post and Story media.

## Supabase project advisories observed

- Leaked-password protection is disabled in Auth settings.
- The Story delete, insert, and update RLS policies have performance advisories because auth function calls are evaluated per row. These are optimization warnings, not evidence that access control is bypassed.

## Production preparation status

- Applied migration `20270102084545_add_story_media` to the Supabase production project. Verified that `stories.media_path` and `stories.media_type` exist and that the content/media-type/pair constraints are present.
- Deployed `poppit-api` Edge Function version 7 with JWT verification still enabled. The new signed-download authorization accepts post media and unexpired Story media under the caller's RLS context.
- The frontend branch is still unmerged; the live website has not been updated to the new Stories interface.

## Release gate

Do not merge or deploy the frontend overhaul until the latest branch passes automated checks and the manual media flows above have been tested. The production database and API prerequisites are now in place, but actual B2 upload/playback, Story privacy/expiry, and editor exports still need real-browser verification.
