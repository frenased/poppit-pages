# POPPIT

POPPIT is a social web application. This public repository contains the deployable frontend source and GitHub Pages workflow. The original development repository remains private.

## Frontend
After the Pages workflow succeeds, the site will be at https://frenased.github.io/poppit-pages/.

## Architecture
- React 19, TypeScript, Vite 8 frontend in `poppit-app/`.
- GitHub Pages static hosting using `.github/workflows/deploy-pages.yml`.
- Supabase Auth, Postgres, RLS, and Edge Function `poppit-api`.
- Private Backblaze B2 media with Supabase Storage fallback.

## Build locally
Use Node.js 22 and npm:

```sh
cd poppit-app
npm ci
npm run typecheck
npm run build
npm run dev
```

## Supabase secrets
The Edge Function URL is `https://yhqzauztfqwohjdyydzm.supabase.co/functions/v1/poppit-api`. Add the following secrets in Supabase Dashboard → Edge Functions → Secrets, not in GitHub or frontend code:

- `B2_APPLICATION_KEY_ID`
- `B2_APPLICATION_KEY`
- `B2_BUCKET_NAME`
- `B2_REGION`
- `B2_S3_ENDPOINT`
- `OPENAI_API_KEY` (required for AI features)
- Optional `POPPIT_AI_MODEL` (defaults to `gpt-4o-mini`)

AppDeploy secrets do not automatically transfer to Supabase. Never paste secrets into chat or commit them. The browser Supabase key in `src/lib/supabase.ts` is publishable; never use a service-role key in frontend code.

## Database files
`supabase/schema.sql` is a snapshot, `supabase/security_policies.sql` contains RLS policies, `supabase/migrations/` contains tracked migrations, and `supabase/database.types.ts` contains generated types. Do not replay the full schema snapshot against the existing production database.

## Media
The app has a 100 MB upload limit. B2 uses short-lived signed URLs; Supabase Storage remains a fallback for files up to 50 MB. Real device upload, playback, and cleanup tests are still required before claiming media publishing is production-verified.

## GitHub Pages setup
In repository Settings → Pages, select **GitHub Actions** as the deployment source. The workflow builds `poppit-app`, runs TypeScript checks, and deploys the static output. GitHub Pages serves only the frontend; privileged operations stay in Supabase.

## Security and status
No user records, Auth accounts, media objects, or provider secrets belong in this repository. AI calls remain unavailable until `OPENAI_API_KEY` is configured in Supabase and tested. The public source repository is separate from the private development repository.
