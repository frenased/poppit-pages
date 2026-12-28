# POPPIT quality assurance

Last reviewed: 2026-12-28

## Automated checks

The GitHub Actions workflow `POPPIT quality checks` runs:

1. `npm ci` using the committed lockfile.
2. `npm run typecheck`.
3. `npm run build`.

Evidence:
- Commit `8638106597895ed1197cdf31c3a2d91336b60628`: TypeScript validation and production build passed.
- The preceding baseline run failed before build because `VideoTrimEditor.tsx` had a missing closing parenthesis in the filmstrip JSX. That defect was fixed in the working branch.
- A later media-storage change makes new post uploads B2-only; it requires a fresh automated run before merge.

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

## Release gate

Do not merge or deploy this overhaul until the current branch passes automated checks and the manual media flows above have been tested. Apply the Story media migration and deploy the updated Edge Function before deploying the frontend that depends on those Story columns.
