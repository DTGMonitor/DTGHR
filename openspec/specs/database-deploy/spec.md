# database-deploy Specification

## Purpose
How migrations and Edge Functions reach the live Supabase project: by hand, from the "Deploy database" button, on the branch of the pull request that needs them, before it is merged, because the site ships within a minute of a merge.
## Requirements
### Requirement: The database is deployed by hand, from a chosen branch

The "Deploy database" workflow SHALL run only when a person starts it from the GitHub Actions tab. It SHALL NOT run on a push or a merge to `main`. The person SHALL choose the branch it runs from, and the workflow SHALL deploy the migrations and Edge Functions of that branch.

#### Scenario: A merge does not deploy the database
- **WHEN** a pull request that adds a migration is merged into `main`
- **THEN** no "Deploy database" run starts

#### Scenario: Deploying from a pull request's branch
- **WHEN** someone starts "Deploy database" on `feat/x`, which adds `20270101000100`
- **THEN** the run deploys `20270101000100` from `feat/x`, before `feat/x` is merged

### Requirement: The run checks before it writes

Every run SHALL first run the database test suite (`npm run test:db`) on the chosen branch, and SHALL stop without touching the live project if a check fails. It SHALL then list the live project's migrations against the branch's, and show what a push would apply. A run SHALL be a dry run unless the person turns that off when starting it. A dry run SHALL stop after the list and the preview.

#### Scenario: A failing test stops the run
- **WHEN** someone starts a run on a branch whose `npm run test:db` fails
- **THEN** the run fails before it connects to the live project, and nothing is applied

#### Scenario: A dry run applies nothing
- **WHEN** someone starts a run with the dry-run option left on
- **THEN** the log shows the migration list and the migrations a push would apply, and nothing is applied

#### Scenario: A real run applies the missing migrations
- **WHEN** someone starts a run with the dry-run option off, and live lacks `20270101000100`
- **THEN** the run applies `20270101000100`, and the migration list at its end shows it on both sides

### Requirement: The run targets the live project, and leaves the repository as it is

The run SHALL point every CLI command at the linked live project, not at a local stack. It SHALL turn migrations on for its own run only. The `[db.migrations] enabled = false` setting in the committed `supabase/config.toml` SHALL stay as it is. The run SHALL use a pinned version of the Supabase CLI.

#### Scenario: Migrations are switched on for the run only
- **WHEN** a real run applies a migration
- **THEN** the migration is applied on live, and `supabase/config.toml` on every branch still says `enabled = false`

#### Scenario: A new CLI release
- **WHEN** Supabase releases a new CLI version
- **THEN** the run keeps using the pinned version until a commit changes it

### Requirement: A branch behind live is refused

The run SHALL fail, and apply nothing, when the live project holds a migration that the chosen branch does not have.

#### Scenario: A branch that is behind main
- **WHEN** live holds `20270101000100`, and someone starts a real run on a branch made before that migration was added
- **THEN** the run fails at the push preview, its migration list shows the version missing from the branch, and nothing is applied

### Requirement: Edge Functions are deployed only when asked for

The run SHALL deploy Edge Functions only when the person turns on the Edge Functions option when starting it, and only in a real run. `send-notifications` SHALL be deployed without JWT verification, because pg_cron calls it with its own secret.

#### Scenario: Migrations only
- **WHEN** someone starts a real run with the Edge Functions option off
- **THEN** no Edge Function is deployed

#### Scenario: Functions too
- **WHEN** someone starts a real run with the Edge Functions option on
- **THEN** every function under `supabase/functions/` is deployed after the migrations, and `send-notifications` without JWT verification

### Requirement: One deploy at a time

Runs SHALL NOT overlap. A run started while another is going SHALL wait for it to finish, and SHALL NOT cancel it.

#### Scenario: Two people press the button
- **WHEN** a second run is started while a first is applying migrations
- **THEN** the second waits, and starts once the first has finished

### Requirement: A migration is deployed before the merge that needs it

The migration runbook (`supabase/README.md`) SHALL say to deploy a pull request's migrations with the button, from its branch brought up to date with `main`, after CI passes and before the merge. The runbook SHALL keep the push by hand from a laptop as the fallback.

#### Scenario: Shipping a pull request with a migration
- **WHEN** someone follows the runbook to ship a pull request that adds a migration
- **THEN** they wait for CI, run the button as a dry run, then as a real run, and only then merge

