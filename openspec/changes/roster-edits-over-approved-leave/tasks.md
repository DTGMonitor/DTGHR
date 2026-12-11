# Tasks

## 1. Migration: the balance and the leave's cells

- [x] 1.1 Branch from an up-to-date `main`, bringing the archive commits on `chore/archive-deploy-database-button` along so they ride with this change
- [x] 1.2 New migration in a single `begin; … commit;`, safe to re-run, dated after the latest on `main`. Take each redefined function from its latest migration, and change no signature
- [x] 1.3 Private helper returning the dates charged to annual leave for a set of employees up to a date, per design 1: AL cells; leave days with no cell for `on_roster` requests; leave days as today for the others
- [x] 1.4 `leaves_annual_position` and `schedules_leave_and_loading` both read the helper
- [x] 1.5 `leaves_apply_to_roster` also replaces AL when the leave's code is not AL, per design 5
- [x] 1.6 `schedules_fill_office_days` writes the approved leave's code and upserts its `leave_roster_cells` record, per design 6
- [x] 1.7 Repair of office months already filled over approved leave, per design 7

## 2. Migration: the check, the record and the notification

- [x] 2.1 Table `leave_day_changes`, RLS on and no grants, per design 3
- [x] 2.2 `schedules_edit_effect(p_schedule_id, p_items)`: administrators only, writes nothing, returns the leave days touched and the balance before and after for each employee, per design 2
- [x] 2.3 Private helper that writes a cell and keeps `leave_day_changes`, used by `set_schedule_cell` and `review_shift_change`
- [x] 2.4 `schedules_apply_roster_pattern` removes the change record where it writes the leave back
- [x] 2.5 `leave_day_changed` notification, one per request per action, excluding the actor and the employee's own proposal; a failure never undoes the edit
- [x] 2.6 `SCHEDULE_CELL_UPDATED` names the employee, the code before and after, and the leave affected. First check who can read the activity log, and leave the leave type out if anyone but administrators can
- [x] 2.7 `leaves_get` returns the changed days
- [x] 2.8 Revoke the private helpers from `public`, `anon` and `authenticated`; grant the check to `authenticated`

## 3. Database tests

- [x] 3.1 Balance, in a new suite `roster_leave_edits.test.mjs`, for crew and office staff, comparing both balance functions each time: AL changed to SL, SP, B and D; a day moved; a cell cleared; no roster yet; a request with `on_roster = false`
- [x] 3.2 Sick leave approved over AL, then cancelled
- [x] 3.3 Office month created and filled after the approval, then the leave cancelled; a month deleted, recreated and filled again
- [x] 3.4 The repair: a filled D becomes AL, a D set by hand stays, a second run changes nothing
- [x] 3.5 The check against the truth: for each kind of edit, the balance it predicts equals the balance after the edit. It writes nothing, and refuses a non-administrator
- [x] 3.6 The change record: changed, changed twice, changed back, regenerated; visible through `leaves_get` and not by direct read
- [x] 3.7 Notifications: one per edit, one per request for a proposal, none for the actor, the employee's own proposal or an unrelated edit
- [x] 3.8 `npm run test:db` passes; note any expectation that changes in another suite

## 4. Front end

- [x] 4.1 Route, service method and types for the check, and for the changed days on a leave request
- [x] 4.2 `SchedulesPage`: run the check only when the old or new code is AL or the date is in one of the month's `leaves`; save nothing if it fails
- [x] 4.3 `CellEditor`: the confirmation inside the panel, with Go back and Change it. Escape and a click outside count as going back
- [x] 4.4 Approvals panel: the same confirmation before approving days that affect leave, for approving all and for approving some
- [x] 4.5 `LeaveDetailPanel`: the changed days in the timeline
- [x] 4.6 `npm run build` passes
- [x] 4.7 In the browser on the local stack: change an AL day, enter AL with no request, clear a day, change an ordinary day, approve a proposal, and open the request as the employee

## 5. Ship

- [x] 5.1 Plain SQL check, read-only, listing: each person whose balance will change, with before and after; office cells the repair will rewrite; non-annual leave approved over AL. Run it on live with `--read-only` and do not commit the output
- [x] 5.2 Review the list with HR and settle the cells to correct by hand (11 December 2026: the list is empty)
- [x] 5.3 Push the branch and hand over the compare link and the pull request description
- [ ] 5.4 Deploy database button on the branch: dry run, then the real run, before the merge
- [ ] 5.5 Run the check again and compare with the reviewed list, then merge
- [ ] 5.6 On live: the warning appears on a day of approved leave, and going back changes nothing
- [ ] 5.7 Tell HR what the warning means, and that a roster edit now changes the balance
