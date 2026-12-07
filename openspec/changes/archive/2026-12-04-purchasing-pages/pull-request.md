# Purchasing on pages, and the roster split by work pattern

> **Push the migrations to live before merging.** The new pages call
> `purchases_get` with a view, which the live database only understands once
> `20261203000100_purchasing_pages.sql` is applied.
> `20261204000100_roster_split_by_work_pattern.sql` goes in the same push.
> The order is in [Merging](#merging) below.

Two changes on one branch, so there is one deploy and one push to the
database. They share no file.

- **Purchasing:** pages instead of drawers, one request form for everyone,
  decline instead of petty cash. Three pieces of feedback on the flow that
  went live in #10, and what this does about each. Most of this description.
- **The roster:** staff see the roster of their own work pattern and not the
  other group's. It is under
  [The roster, split by work pattern](#the-roster-split-by-work-pattern).

## What changes for people

**1. A purchase opens on a page of its own, not in a drawer.**

| Who | Page | Address |
| --- | --- | --- |
| The requester | the request form, then the progress view once it is submitted | `/purchasing/requests/new`, `/purchasing/requests/<id>` |
| Finance, the approver, the director | the handling page: the request, summary, file and history beside the step to take now | `/purchasing/register/<id>` |
| The checker | goods received, in one column for a phone | `/purchasing/check/<id>` |

- The lists on `/purchasing` stay; a row opens the page that belongs to its
  tab. Vendors keep their drawer.
- A half-typed request survives leaving the page: it is put back on return,
  with a line saying so. It is kept in the browser tab only and cleared on
  save, submit, discard and sign-out. Files can't be kept; the page names
  the ones to choose again.
- Finance edits the purchase lines in a table when there is room for one,
  and in cards when there isn't (a phone, or a 1280 px laptop).
- Links already sent (`/purchasing?open=<id>` in notifications and emails)
  still work: they forward to the right page for whoever opens them.

**2. Petty cash is out of this flow.** The "Petty cash" button and status
are gone. Finance has **Decline** on a submitted request instead, with a
reason the requester is told, and a ready-made one for the common case
("Under the petty-cash limit: buy it from petty cash and bring the receipt
to finance"). When the amount being sourced is at or below the petty-cash
limit the handling page points it out, and refuses nothing: urgent,
related-party and sole-source purchases belong here at any value.

The request form says up front that anything up to the limit needs no
request. Purchases already closed as petty cash become `cancelled` with the
reason "Closed as petty cash"; their history keeps the old event.

**3. Everyone asks the same way.** Someone from finance (or the approver, or
the director) who asks for something fills in the same form as anyone else
and follows it on the same progress view, with no prices, vendor or checker
on it, and a link to the register where they handle it. The request page
has a plain "Attach a file" and no list of document types. Finance's
document types are on the handling page only, where each step asks for its
own by name ("Add a quote", "Invoice", "Faktur pajak").

## How it works

- **The page asks for a view, and the server checks it.** `purchases_get`
  takes `requester`, `full` or `checker`. The copy that comes back is that
  view's, with that view's actions (`can`) and the document kinds it may
  attach (`attachable`), and lists every view the caller holds (`views`).
  A view the caller doesn't hold is "not found". `purchases_mine()` always
  returns requester copies and `purchases_to_check()` checker copies,
  whatever the caller's role.
- **`purchases_decline(p_id, p_reason)`** is new: finance only, `submitted`
  only. `purchases_close_petty_cash` is dropped, and finance's cancel now
  covers `sourcing` to `ordered` only.
- **Notification links** point at the new pages.
- `PurchaseDrawer.tsx` is deleted; its panels are moved, not rewritten, into
  `src/components/purchasing/` (`steps/`, `Tracking`, `Summary`, `Lines`,
  `History`, `PurchaseFile`).

The design, with the alternatives that were turned down, is
`openspec/changes/archive/2026-12-04-purchasing-pages/design.md`.

## Changes outside purchasing

Worth a look when reviewing, because they reach other pages:

- **`.dtg-btn-ghost` gets a definition** in `src/index.css`. The class was
  already used in 30 places on `main` and never defined, so those buttons stacked
  their icon above the label. They now sit on one line, with muted text and
  a hover. Every existing use sets its own padding and size, which still
  apply.
- **`useDialog().prompt` takes `suggestions`**: ready-made answers filled in
  with one click. Only the decline and cancel prompts pass it.
- The purchase links in the asset drawer and on the finance request page
  point at `/purchasing/register/<id>`.
- `AuthContext` clears the kept form text on sign-out.

## The roster, split by work pattern

Management's feedback on the roster page, December 2026: shift workers have
no need to see the regular day workers' roster, and vice versa. It is a rule
in the database, so the other group's rows are not returned by the page, the
name list or a direct read of `shift_assignments`. This closes what
`20261013000100` (the roster, open to all staff) opened.

You see a row in a month when you share a group with it that month:

| Viewer | Sees |
| --- | --- |
| Crew | the crew, plus a back-up engineer in a month they hold a DS or NS day |
| Office-day staff | office-day staff |
| Back-up engineer, in a month they hold a shift | office-day staff and the crew |
| Management capability | every active employee |
| Finance | whatever their own work pattern gives |
| Director, executive | everyone, former staff and drafts included |
| Account with no employee record | nothing |

It is not the rule from before October:

- Finance loses its exception. Payroll counts shift days in the database,
  not through the viewer, so no payslip changes.
- The crew now sees a covering back-up engineer's whole row for that month.
- The Management capability sees both groups: active staff only, with no
  leave list and no colleague's balance.
- Leave reasons and leave balances stay as October left them;
  `get_schedule_detail()` is not touched.

What it touches:

- `20261204000100_roster_split_by_work_pattern.sql` redefines the two
  visibility functions and adds a helper for "covers the roster this month".
  The name list, the read policy and the schedule detail follow from those.
- `SchedulesPage`: the caption counts a covering back-up engineer as
  "Back-up". `SettingsPage`: the help text of Management and Back-up
  engineer.
- `schedules.test.mjs`: the visibility steps, rewritten and extended.

Office-day staff lose their only view of who is on shift, because the
dashboard's crew line is for management. Someone who needs both groups is
given Management in Settings → Permissions. Only that capability opens both:
a line manager without it does not see a report in the other group.

The design is
`openspec/changes/roster-split-by-work-pattern/design.md`.

## Also on this branch

OpenSpec housekeeping that was waiting for a pull request with real changes
in it: the tick-offs and archive of `add-purchasing-flow` (shipped in #10),
and the archive of the purchasing change. The roster change is not archived
here, because its last steps happen on live.

## Tested

- `npm run test:db`, `npx tsc -b --noEmit` and `npm run build` pass. The
  purchasing tests gain the views, the actions and document kinds per view,
  decline, the old petty-cash rows, the notification links, and replaying
  the migration twice.
- Purchasing in a browser, before the roster change was merged in: the 68
  migrations up to `20261203000100` applied in order to a local Supabase
  stack (Postgres 17), and the pages driven in Chrome as the requester,
  finance, the approver, the director and the checker: 108 checks, at 1440,
  1366, 1280, 1100 and 390 px wide. One purchase from request to match; a returned
  request; an urgent one with its screenshot; a decline; a finance user's
  own request; a purchase the approver sends back, a delivery the checker
  rejects and an invoice above the approved amount; old `?open=` links;
  addresses that aren't the caller's.
- The roster: eight of the rewritten visibility steps fail without
  `20261204000100` and pass with it. `npm run test:db`, `npx tsc -b --noEmit`
  and `npm run build` were run on the two changes together.

Not covered by that, so it is on the list below: live itself. "Print order"
was moved without changes and only checked for being offered. The roster
page's "Back-up" caption was not looked at in a browser.

## Merging

The deploy workflow for the database applies nothing, and Vercel ships the
site within a minute of the merge, so the migration goes by hand, first.

- [ ] CI is green.
- [ ] From this branch, up to date with `main`, with
      `[db.migrations] enabled = true` in `supabase/config.toml` for the
      push only (never committed):
  - `npx supabase@latest migration list --remote` shows only
    `20261203000100` and `20261204000100` as local-only;
  - `npx supabase@latest db push --remote --dry-run`, then
    `npx supabase@latest db push --remote --skip-vault --yes`;
  - `migration list --remote` again, then `git checkout supabase/config.toml`.
- [ ] Merge straight after. Until the new pages deploy, the old drawer runs
      on the new database with two gaps: the "Petty cash" button fails with
      a message, and someone who is finance, the approver or the director
      can't act as the requester or the checker of a purchase. The roster
      rule is in force from the push; the roster page already live draws it
      as it is.
- [ ] On live, once deployed:
  - an old notification link (`/purchasing?open=<id>`) lands on the right
    page;
  - as a finance user, ask for something with a file attached: same form as
    anyone, and it is followed on the progress view;
  - decline a small request with the ready-made reason: the requester reads
    "Declined" and why;
  - one purchase through to payment, with the delivery recorded on a phone;
  - the roster as an office-day account: a published month shows no crew
    row;
  - the roster as a crew account: no office-day row, except the back-up
    engineer in a month they hold a shift;
  - the roster as an account with Management: both groups.
- [ ] Tell finance: "Petty cash" is gone from purchasing and "Decline"
      replaces it; petty-cash purchases don't come through here.
- [ ] Tell staff: the roster now shows their own group only, and whom to
      ask if they need both.

**Rollback:** revert the merge. The old front end runs on the new database
with the two gaps above, so the database stays as it is while the problem
is fixed. To open the roster again, a new migration re-applies the two
visibility functions from `20261013000100`.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
