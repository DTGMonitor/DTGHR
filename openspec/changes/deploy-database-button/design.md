## Context

`.github/workflows/supabase-deploy.yml` runs on every push to `main` that
touches `supabase/migrations/**` or `supabase/functions/**`. It has two jobs.
`test` runs `npm run test:db`. `deploy` runs `supabase link`, `supabase db push`
and a loop of `supabase functions deploy`, using CLI `latest`.

Three things stop it from working:

1. The token. `SUPABASE_ACCESS_TOKEN` was refused from 16 October 2026. It was
   renewed on 7 December 2026.
2. CLI v3 commands target the local stack unless given `--remote`.
3. `supabase/config.toml` has `[db.migrations] enabled = false`, on purpose,
   because the migrations can't replay on a fresh local stack. With that
   setting, `db push` prints "Skipping migrations" and pushes nothing. That is
   what the green runs before October did.

Since 23 November every migration has been pushed from a laptop with the steps
in the `db-push` memory note: migrations on in `config.toml` for the push
only, `migration list --remote`, `db push --remote --dry-run`,
`db push --remote --skip-vault --yes`, the list again, then
`git checkout supabase/config.toml`. CLI 3.4.0 did this on 25 November, and
3.5.0 is current today.

Vercel deploys the site from `main` within a minute of a merge, with no hook
into this workflow.

## Goals / Non-Goals

**Goals:**
- The laptop steps run on GitHub, the same way each time, started by a person.
- The database goes live before the merge, so the site never runs ahead of it.
- A run can't apply anything until the tests pass and the person has seen
  what it will do.

**Non-Goals:**
- Deploying on merge, or holding the Vercel deploy until the database is done.
- Approval gates (GitHub environments with required reviewers). See Risks.
- Pushing migrations out of order (`--include-all`). That stays a hand job.
- Changing `ci.yml`.

## Decisions

### 1. `workflow_dispatch` only, from the branch the person picks

The `push` trigger goes. GitHub's "Run workflow" button has a "Use workflow
from" branch picker. The run checks out that branch and deploys its
migrations. For a pull request, that is its own branch, brought up to date with
`main`, after CI passes and before the merge.

*Instead:* run it on merge and accept the race. This was turned down, because
purchasing-pages and role-assignment both needed the database first, and a
run that tests before pushing always loses to Vercel.

*Instead:* hold Vercel until the database is done. This was turned down
because it needs a Vercel ignore step or deploy hook, plus a check of what
live has, for a team that ships a few times a month.

GitHub shows the button only for workflows on the default branch. So the
button exists once this change is merged, and its first run happens after
that.

### 2. Two inputs, both safe by default

| Input | Type | Default | Effect |
| --- | --- | --- | --- |
| `dry_run` | boolean | `true` | stop after the list and the push preview |
| `functions` | boolean | `false` | after the migrations, deploy every Edge Function (real runs only) |

Leaving both alone gives a run that writes nothing. Shipping takes two
presses: a dry run to read, then a real run.

### 3. One job, in this order

```
checkout (chosen branch)
setup-node 22, npm ci
npm run test:db            ── fails → stop, live untouched
setup-cli (pinned 3.5.0)
supabase link
switch migrations on       ── in the runner's copy of config.toml only
supabase migration list --remote
supabase db push --remote --dry-run
── dry_run: stop here ──
supabase db push --remote --skip-vault --yes
supabase migration list --remote
── functions: deploy each, send-notifications with --no-verify-jwt ──
```

It is one job, not two as now, so the tests and the push run on the same
checkout and nothing has to be passed between jobs.

`db push --remote --dry-run` fails by itself when live holds a version the
branch lacks ("Remote migration versions not found in local migrations
directory"). That is the "branch behind live" refusal. It comes before the real
push, and it needs no extra code. The list just before it shows which version
is missing.

### 4. Migrations on for the run only

A `sed` changes `enabled = false` to `enabled = true` inside the
`[db.migrations]` section of the checked-out `config.toml`, and a `grep`
confirms the change took. Nothing is committed, and the runner is thrown away
after the run. The file has other `enabled = ...` lines, so the substitution
is limited to that section.

### 5. Pinned CLI

`supabase/setup-cli` with `version: 3.5.0` replaces `latest`. The v3 default
change is the reason this is pinned: a release that changes what a command
targets must not change what the button does without a commit.

### 6. Credentials through the environment

`SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD` and `SUPABASE_PROJECT_ID`
stay repository secrets, passed as environment variables, which the CLI reads.
`--password` is no longer passed on the command line.

## Risks / Trade-offs

- **Anyone with write access can press it, from any branch.** That includes a
  branch whose workflow file has been edited. → This was already true of the
  repository secrets, and a dry run is the default. If more people get write
  access, add a GitHub environment `production` with a required reviewer.
  That is one setting and a one-line `environment:` in the job.
- **Forgetting to press it.** Then the merge ships a site ahead of its
  database, as before. → The runbook makes it a step before merging, and the
  pull request descriptions written here already list it.
- **The token can lapse again.** → The run fails at `supabase link` with
  "Invalid access token". It fails safe, and the message is clear.
- **Out-of-order migrations** need `--include-all`, which the button doesn't
  offer. → The real run fails at the push and applies nothing. Push that one
  by hand, as in the runbook.
- **A real run applies whatever the branch holds that live lacks**, including
  a migration someone forgot was there. → The dry run lists the versions
  first.

## Migration Plan

1. Merge this change. It has no migration. The site redeploys, which changes
   nothing for users.
2. From `main`, press "Deploy database" as a dry run. `supabase link` passing
   proves the new token, and the list should show nothing local-only.
3. The next pull request with a migration ships with the button: dry run, real
   run, merge.

Rollback: revert the merge. The old workflow comes back, and it runs on the
next merge with a migration and pushes nothing.

## Open Questions

None.
