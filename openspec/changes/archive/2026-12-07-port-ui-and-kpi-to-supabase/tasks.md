# Tasks

Ordered so that every stage ends with something that runs. When stage 3 breaks,
it is stage 3 — because stage 2 was green.

## 0. Prerequisites

- [x] Apply migration 7 to live so it matches the repo (independent of this change)
      — applied 20 Sep 2026 via the SQL Editor. Verified: `reactivate_employee`
      returns PT403 to an anonymous caller (was PGRST202 404), `annual_leave_state`
      returns 200.

No dev project. The existing one is built, migrations 1–7 are applied, and a
second project would have to be kept in step by hand. Stages 1–6 run against
live from `localhost`, which is safe while the work is read-only or additive:
new tables and new functions, nothing dropped or rewritten.

The exception is stage 2, the first migration that touches `employees`. Prove it
on a clean database with `npm run test:db` before it goes near live, and take a
backup first.

## 1. The DTG screens onto Supabase

Revised 21 Sep 2026: Nurhuda wants his own screens, not Lintang's re-themed —
he intends to replace that frontend wholesale. Lintang's data layer stays.

- [x] Bring across `tailwind.config.js`, `src/index.css`, `public/brand/`, `src/components/brand/`
- [x] Shell: `Layout`, `Header`, `Sidebar`, `AuthShell`
- [x] `LoginPage` and `SetPasswordPage` — main's Supabase auth calls kept verbatim
- [x] Dashboard, Employees, Leave and Roster taken from the branch and rewired
- [x] Roster grid fixes carried over: full-width table, `ON DUTY` cover row, name column sizing
- [x] Shared UI primitives: `Modal`, `Drawer`, `Alert`, `Spinner`, `StatTile`, `icons`
- [x] Salary panel and `dashboardSample.ts` removed — placeholder figures, shown
      to every employee alike; payslips to be done properly later
- [x] Verify: `npm run build`, and all five screens screenshotted at 1495px and 390px
- [x] Re-add from Lintang's version, onto these screens: leave overview cards,
      leave activity feed, holiday calendar (components kept, now unreferenced)
      — done later: the summary cards on the Leave page, the activity feed through
      the leave routes, and the holiday calendar on the roster and in Settings

## 1b. Roles

Four roles replace `is_superuser`. Everything downstream keys off this, so it
lands before the review chain and before the visibility policies.

- [x] `user_role` enum: admin | executive | finance | employee; column on the
      profile, defaulting to employee; existing superusers backfilled to admin
- [x] `is_superuser` mirrored from the role by trigger, both ways, so anything
      still reading it stays consistent mid-deploy
- [x] `is_admin()` keeps its meaning and now covers the executive too;
      `is_hr_admin()`, `is_executive()`, `is_finance()`, `current_user_role()`
- [x] Leave: either admin or executive may approve, one signature settles it,
      the executive may overturn, and the reversal is named in the activity trail (later reversed by
      `20260926000300_leaves.sql`: a decision stands, nobody overturns)
- [x] Balance reconciliation on a reversal — the days only move on an actual
      transition, so re-approving cannot double-count and overturning an
      approval gives the days back
- [x] Finance is excluded from `is_admin()`, so leave approval, employee edits
      and account creation are already refused
- [x] `bootstrap_session` carries the role and its capability flags
- [x] Frontend types carry `role` and the capability flags
- [x] Verify: `npm run test:db` — 42 existing checks still green, 11 new ones
- [x] Apply to live (needs Nurhuda: it alters `users` and replaces four functions)
      — live since September; `admin` was renamed `director`
- [x] Set Peter to `executive` and Himawan to `finance` by hand after applying
      — and since November the director assigns roles in Settings (`role-assignment`)
- [x] KPI and compensation two-signature chain — lands in stage 4, with the tables
      — built for KPI, salary reviews and payroll (`20260926000500`–`000700`)
- [x] ~~Finance reads the compensation columns~~ — dropped: finance prepares
      payroll and opens payslips, and reads no salary review or scorecard

## 2. Schema

- [x] `20260921000200_employee_profile_and_kpi.sql`: 23 profile columns,
      `work_pattern`, `is_backup_engineer`, `kpi_review_required` + reason,
      `photo_path`, and the four KPI tables. Entirely additive.
- [x] Seed the six role templates, generated from
      `backend/app/data/kpi_role_templates.json` rather than retyped
- [x] Verify: 8 new checks, `npm run test:db` green (61 total)
- [x] Extend `create_employee()` for `DTG-YY-NNN` numbering — `20260926000200_people.sql`
- [x] Storage bucket `employee-photos` (private, signed URLs) — `20260926000200_people.sql`;
      fetched through the signed-in session rather than signed URLs

## 3. Scoring and reward as SQL

Built in `20260926000500_kpi.sql`, tested in `supabase/test/areas/kpi.test.mjs`.

- [x] `kpi_score()` — weights, 0–5 factors, N/A reallocation, out of 130, band
- [x] `kpi_reward()` — bonus tiers, gates, recommended bonus, proposed salary
- [x] Port the 51 Python scoring assertions into `supabase/test/`
- [x] Verify: the worked example from the role documents (a 20% KPI rated 4 contributes 23.0)

## 4. Review chain as RPC

Built in `20260926000500_kpi.sql` (`kpi_create/submit/approve/return_review`,
plus publishing to the employee), tested in `kpi.test.mjs`.

- [x] `open_kpi_review()`, `set_kpi_rating()`, `set_kpi_reward()`,
      `submit_kpi_review()`, `approve_kpi_review()`, `return_kpi_review()`
- [x] RLS on `kpi_reviews` and `kpi_review_items`; salary columns admin-only
- [x] Ratings lock on submit; reward stays editable for assessor and approver
- [x] Exempt employees (founders, under a year) refused with their reason
- [x] Verify: port the 18 route tests

## 5. Visibility as RLS

Built in September (`20260926000400_schedules.sql`, `20260928000600`), opened
to all staff in October (`roster-open-to-staff`), and split by work pattern
again in December (`roster-split-by-work-pattern`). The spec is
`roster-visibility`; this change's `schedule-visibility` delta is dropped.

- [x] `current_work_pattern()`, `is_backup_engineer()` helpers
- [x] Policies on `shift_assignments`, `work_schedules`, `employees`
- [x] Port the nine leak tests — office staff see no roster rows, roster crew see
      no office-day rows, back-up sees both, clearing the flag withdraws it,
      former staff visible only to an administrator
- [x] Verify: sign in as four different people and compare

## 6. Frontend onto the new backend

Built: the profile page with photo, `src/lib/routes/kpi.ts`, `KpiReviewPanel`.

- [x] `employeeService` — profile detail, update, photo via Storage
- [x] `kpiService` — the RPCs from stage 4
- [x] KPI page and scorecard panel against real data
- [x] Reward panel — admin-only, hidden for anyone else
- [x] Verify: the full chain, Nurhuda assesses → Peter approves

## 7. Close out

Closed on 7 December 2026, after a check of the specs against the code.

- [x] ~~Delete `backend/alembic/versions/0010_employee_profile_and_kpi.py` from the branch~~
      — moot: Alembic and the `backend/` folder are gone
- [x] ~~Update `supabase/README.md`'s endpoint map~~ — dropped: the specs
      `employee-profile`, `performance-reviews` and `access-roles` describe them
- [x] Apply to live, after a backup — every migration it planned is live
- [x] Archive this change
