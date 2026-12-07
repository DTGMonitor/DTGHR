## 1. Workflow

- [x] 1.1 In `.github/workflows/supabase-deploy.yml`, replace the `push` trigger with `workflow_dispatch`, with the inputs `dry_run` (boolean, default `true`) and `functions` (boolean, default `false`), each with a one-line description shown on the button. Keep the `concurrency` block (`cancel-in-progress: false`)
- [x] 1.2 Merge the two jobs into one, in the order of design 3: checkout, setup-node 22 with the npm cache, `npm ci`, `npm run test:db`, then `supabase/setup-cli` pinned to `3.5.0`
- [x] 1.3 `supabase link --project-ref "$SUPABASE_PROJECT_ID"`, with the three secrets as job environment variables
- [x] 1.4 Switch migrations on within the `[db.migrations]` section of the runner's `config.toml` only, and fail the step unless a `grep` finds `enabled = true` there (design 4)
- [x] 1.5 `supabase migration list --remote`, then `supabase db push --remote --dry-run`
- [x] 1.6 Only when `dry_run` is off: `supabase db push --remote --skip-vault --yes`, then `supabase migration list --remote` again
- [x] 1.7 Only when `dry_run` is off and `functions` is on: the existing function loop, with `send-notifications` deployed with `--no-verify-jwt`
- [x] 1.8 Rewrite the comment at the top of the file: what the button does, when to press it (before the merge), the two inputs, and the secrets it needs
- [x] 1.9 Check the file parses as YAML and that every `if:` reads the inputs (`inputs.dry_run`, `inputs.functions`)

## 2. Runbook

- [x] 2.1 In `supabase/README.md` → "Applying them", put the button first: CI green, branch up to date with `main`, dry run, real run, then merge. Keep the CLI steps as the fallback, corrected for CLI v3 (`--remote`, migrations on for the push only, never committed, `--include-all` for an out-of-order migration)

## 3. Ship

- [x] 3.1 Push the branch and hand over the compare link and the pull request description
- [ ] 3.2 After the merge, from `main`: press "Deploy database" as a dry run. `supabase link` passes, and the list shows nothing local-only
- [ ] 3.3 On archive, the archive rides with the next pull request that has real changes
