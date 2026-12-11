## Context

The annual balance is computed, not stored: opening balance, plus one day a month, less the distinct dates that are either an AL cell or a leave day inside an approved annual request. `leaves_annual_position` serves the Leave page, the dashboard and the request check; `schedules_leave_and_loading` serves the roster's Annual column and the proposal check. Both hold their own copy of the count.

`leaves_is_leave_day` decides leave days. For the rotating crew it reads the cell and accepts any working or leave code, so a cell changed from AL to SL is still a leave day. For office staff it ignores the cell and looks only at the weekday and the holiday calendar.

Cells are written by these paths:

| Path | Respects approved leave today |
|---|---|
| `set_schedule_cell`: an administrator's edit | no |
| `review_shift_change`: approving a staff proposal | no |
| `schedules_apply_roster_pattern`: the rotation generator | yes |
| `schedules_fill_office_days`: a new month for office staff | **no** |
| `leaves_apply_to_roster` / `leaves_remove_from_roster` | it is the leave |
| `schedules_apply_holiday` | touches only D and PH |
| `save_schedule_assignments`: whole draft | no; no screen calls it |

`get_schedule_detail` already sends administrators the approved leave of the month (`leaves`), and no screen reads it.

## Goals / Non-Goals

**Goals:**
- One date costs at most one day, and the roster HR sees is the roster the balance counts.
- Nobody changes approved leave on the roster without knowing it.
- The request tells the truth about what happened to it afterwards.

**Non-Goals:**
- Blocking the edit. HR has real reasons to make it, and cannot cancel another person's leave.
- Changing the request's dates, its `days_requested` or its status from a roster edit.
- Changing how `days_requested` is counted on submission.
- An administrator's cancel, or a Cancel button in the request list.

## Decisions

### 1. The cell wins, where the request is on the roster

For an approved annual request with `on_roster = true`, a date is charged through the request only when the employee has **no cell** that day and it is a leave day. Where a cell exists, the AL half of the count already covers it: AL is charged, anything else is not.

For `on_roster = false` (approved before approvals wrote to the roster) the count stays as it is. Those requests never wrote their cells, so a DS there says nothing about the leave.

The rule goes into one private helper returning the charged dates for a set of employees up to a date. Both balance functions read it, so they cannot drift apart.

*Alternative: store released days on the request and subtract them.* Rejected: it adds a second truth that every write path must maintain. Reading the cell cannot go stale.

**Clearing a cell does not give the day back.** With no cell, the request is the only evidence, and it says leave. The warning says so.

### 2. The warning is a separate read, not a refusal

A new administrator-only function, `schedules_edit_effect(p_schedule_id, p_items jsonb)`, takes `{employee_id, date, shift_code}` items and keeps nothing. It makes the edit, reads the balance and takes the edit back inside one block, so the figure it reports comes from the same functions as the real one and there is no second copy of the rule to drift. For each employee affected it returns the leave days touched and the balance before and after, as at the end of the open period, which is the figure in the Annual column.

An edit needs confirming when either is true:
- it changes the annual balance, in either direction; or
- the date is in an approved leave, the cell holds that leave's code (or is empty on a leave day), and the new code is different.

The founders carry no balance, so only the second applies to them.

*Alternative: `set_schedule_cell` refuses until called with a confirmed flag.* Rejected: it changes the signature, and migrations go live before the merge, so the site still running would meet a refusal it cannot answer. The warning informs an administrator; it is not a permission. If it is ever skipped, decision 1 keeps the balance right.

The screen calls the check only when it could matter: the old or new code is AL, or the date falls in one of the `leaves` the page already holds. Ordinary edits gain no round trip. If the check itself fails, the edit is not saved and the error is shown.

Approving a proposal sends the days being approved through the same check. The per-employee total matters here: moving an AL day nets to zero, and the administrator should see that.

### 3. A record of changed days, kept beside the request

New table `leave_day_changes`: `leave_request_id`, `date`, `from_code`, `to_code` (null when cleared), `changed_by`, `changed_by_name`, `changed_at`; primary key `(leave_request_id, date)`. RLS on, no grants, read through `leaves_get`.

- `from_code` is the leave's code and is kept through later edits; `to_code` is the latest.
- Setting the cell back to the leave's code deletes the row.
- The name is stored because the requester cannot read other users' profiles, as notifications already do.
- The generator, when it writes the leave back, deletes the row for that date.

One private helper does this for both `set_schedule_cell` and `review_shift_change`, around the existing `write_schedule_cell`. `write_schedule_cell` itself stays a plain writer.

### 4. One notification per request per action

`leave_day_changed`, tone `reminder`, source `leave_requests`, so the link opens the request. It goes to the employee, not to the person making the change. A reviewed proposal sends one notification per leave request, listing the days. It sends none when the employee raised the proposal, since the decision notice already tells them.

As with the other notifications, a failure is a warning in the log and never undoes the edit.

### 5. Approving non-annual leave replaces AL

`leaves_apply_to_roster` also replaces a cell holding AL when the leave's own code is not AL, and remembers AL as the code it replaced. `leaves_remove_from_roster` needs no change: cancelling puts AL back, and the day is charged again.

Other leave codes (SL, DL, SP, ST) and B, O and PH stay as they are.

### 6. The office-day fill writes the leave

Where the fill would write D on a day inside an approved, on-roster leave, it writes the leave's code and records D in `leave_roster_cells`, the same step the generator takes. The record is an upsert, because a deleted and recreated month leaves old records behind.

### 7. Repairing months already filled

Some office-day months may already hold D over approved leave. Under decision 1 those days would be given back wrongly. The migration repairs them: a working cell on a leave day of an approved, on-roster request, with no `leave_roster_cells` record and an employee on office days, takes the leave's code and gains its record.

A cell **with** a record was written by the leave and changed by a person since. It is left alone. That is exactly the case decision 1 is for.

The check in the migration plan lists these cells before anything runs. If HR says one of them was really worked, it is set back by hand after the migration, with the new warning.

Days where non-annual leave was approved over AL are listed but not repaired automatically: whether the day was annual or sick is HR's answer, not ours.

## Risks / Trade-offs

- [Balances change on the day it goes live, mostly upwards] → The check lists every person with the figure before and after. HR reviews it first.
- [A cell is blank by mistake and the day stays charged] → Intended; the warning says so when the cell is cleared.
- [Regenerating a month with overwrite writes the leave back over HR's edit] → Already true of every hand edit. The balance then follows the new cells and the change record is removed, so roster, request and balance still agree.
- [An office worker whose weekday was B before the request is approved is asked for 1 day and charged 0] → Follows from the cell deciding. Rare, and the roster did say they were off.
- [The check predicts a figure the write does not produce] → A test runs the check, makes the edit, and compares the two for every kind of edit.
- [The table of changed days shows an administrator's name to the employee] → The reviewer's name is already shown on the same panel.

## Migration Plan

1. Run the read-only check on live and review the list with HR. The output holds personal data and is not committed.
2. Run the Deploy database button on the pull request's branch: dry run, then the real run, before the merge.
3. Run the check again. The balances should match the reviewed list.

   On 11 December 2026 the check found nothing to change: 5 approved requests, 4 of them on the roster, all agreeing with their cells. Run it again on the day.
4. Merge, which deploys the site. Until then the old screen works as before, without the warning.

Rollback: a migration restoring the previous function bodies. The new table can stay. Repaired cells have records, so cancelling the leave still restores them.

## Open Questions

None blocking. HR's review in step 1 may turn up cells to correct by hand.
