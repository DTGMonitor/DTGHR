## Why

The "Deploy database" workflow has applied no migration since it was written.
Every run since 16 October 2026 has failed at `supabase link` with an invalid
token. The green runs before that pushed nothing, because migrations are
disabled in `config.toml`. Each merge with a migration has been followed by a
push from someone's laptop, and once (role-assignment, 25 November) the site
spent two hours calling a function that wasn't there yet.

Even if it worked, it would push at the wrong moment. It runs after a merge,
while Vercel ships the site within a minute of that merge. Most changes here
are additive, so the database has to go first. purchasing-pages needed exactly
that: the new pages could not run on the old database.

The access token was renewed on 7 December 2026, so the workflow can now reach
the project. It still pushes at the wrong moment, and it would still push
nothing.

## What Changes

- **The workflow becomes a button.** "Deploy database" no longer runs on a push
  to `main`. It runs only when someone starts it from the Actions tab, on the
  branch they choose: normally the pull request's branch, just before merging.
- **It checks before it writes.** Each run runs the database tests, then lists
  the migrations live is missing, then pushes them. A run started as a dry
  run (the default) stops after the list and the push preview.
- **It actually pushes.** The CLI commands target the linked project
  (`--remote`, needed since CLI v3), and migrations are switched on for the run
  only. The committed `config.toml` stays as it is.
- **The CLI version is pinned**, so a new release can't change what the button
  does without a commit.
- **Edge Functions are deployed only when asked for**, with a separate option
  on the same button.
- **The runbook says how to ship a migration**: push with the button, then
  merge.

## Capabilities

### New Capabilities

- `database-deploy`: how migrations and Edge Functions reach the live project,
  who starts it, and in what order relative to the site deploy.

### Modified Capabilities

None.

## Impact

- `.github/workflows/supabase-deploy.yml`: rewritten.
- `supabase/README.md`: "Applying them" describes the button and the order;
  the hand push stays as the fallback.
- Repository secrets: unchanged (`SUPABASE_ACCESS_TOKEN`, renewed 7 December
  2026; `SUPABASE_DB_PASSWORD`; `SUPABASE_PROJECT_ID`).
- No application code and no migration. CI (`ci.yml`) is unchanged.
- Merging redeploys the site, which changes nothing for users.
