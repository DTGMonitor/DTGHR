# Deploy database: a button pressed before the merge, not a hook after it

"Deploy database" has never applied a migration:

- every run since 16 October 2026 failed at `supabase link` with
  `Invalid access token`;
- the green runs before that printed "Skipping migrations" and pushed nothing,
  because `config.toml` keeps migrations off;
- with CLI v3, `db push` without `--remote` targets the local stack anyway.

Every migration since has been pushed from a laptop. Even working, the
workflow would push at the wrong moment. It runs after a merge, while Vercel
ships the site within a minute of that merge, and our changes need the
database first: role-assignment spent two hours calling a function that
wasn't there yet, and purchasing-pages had to be pushed before its merge.

The token was renewed on 7 December 2026. This fixes the rest.

## What changes

- **No more runs on merge.** The workflow is `workflow_dispatch` only:
  Actions → Deploy database → Run workflow, on the branch you pick.
- **Dry run by default.** A run tests the branch (`npm run test:db`), links,
  lists live's migrations against the branch's, and previews the push. Only
  with **Dry run** unticked does it push, then list again.
- **It pushes for real:** `--remote` on every command, and migrations are
  switched on in the runner's copy of `config.toml` only. The step fails
  unless the switch took. The committed file is unchanged.
- **CLI pinned to 3.5.0** instead of `latest`.
- **Edge Functions only when ticked**, and only in a real run. The loop, and
  `--no-verify-jwt` for `send-notifications`, are unchanged.
- **One job** instead of two, so the tests and the push share a checkout. The
  concurrency group is kept: a second press waits.
- **`supabase/README.md` → "Applying them"** now starts with the button (CI
  green, dry run, real run, merge). It keeps the CLI by hand as the fallback,
  corrected for CLI v3, and notes `migration repair` for the SQL-editor route.

The design and the turned-down alternatives (keep it on merge; hold Vercel
until the database is done) are in
`openspec/changes/deploy-database-button/design.md`.

## Tested

- The workflow parses as YAML, with two boolean inputs and the steps in the
  intended order.
- The `config.toml` switch, run on copies of the file (CRLF and LF), changes
  exactly one line, `enabled = false` → `enabled = true` under
  `[db.migrations]`.
- Not run on GitHub yet: the button only appears once the workflow is on
  `main`. The first run is the check below.

## After merging

No migration in this pull request, so nothing to push first.

- [ ] Actions → Deploy database → Run workflow, from `main`, **Dry run**
      ticked. "Link" passes, which proves the new token. The migration list
      shows nothing local-only, and the preview has nothing to push.
- [ ] The next pull request with a migration ships with the button: dry run,
      real run, then merge.

**Rollback:** revert the merge. The old workflow returns and, as before,
fails or pushes nothing.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
