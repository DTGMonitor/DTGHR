## Why

An administrator can change a roster cell covered by approved leave without being told the leave is there. The roster changes, the request does not, and the annual balance charges both. In December 2026 one employee's balance read 1 day when it should have read 3: one annual day had been moved and another re-coded as special leave, both directly on the roster. The only way back was for the employee to cancel approved requests.

## What Changes

- **The roster decides the balance.** Once approved annual leave is on the roster, a day in it is charged only while its cell holds AL, or while the day has no cell. Changing the cell to anything else gives the day back.
- **A warning before saving.** When an administrator's edit takes a day off approved leave, or changes an annual balance, the roster screen says which leave is affected and what the balance becomes, and asks for confirmation. The same check runs when a staff proposal is approved. The edit is never blocked.
- **A record on the leave.** The leave request's detail panel shows each day changed on the roster since approval: from which code to which, by whom, and when. The activity log names the employee and the leave.
- **The employee is notified** when someone else changes a day of their approved leave.
- **Other leave replaces AL.** Approving sick or any other non-annual leave over a cell that already holds AL writes the leave's code there, so the day stops costing annual leave. Cancelling it puts AL back.
- **The office-day fill respects approved leave.** Filling a new month for office staff currently writes D over leave that is already approved. It will write the leave's code, as the rotation generator does. This must ship with the first point, or the fill would give those days back by mistake.

Not included: cancelling or shortening another person's leave as an administrator, and a Cancel button for approved leave in the request list.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `annual-leave-balance`: the roster cell, where there is one, decides whether a day of approved annual leave is charged.
- `leave-on-roster`: non-annual leave replaces AL cells; the office-day fill writes approved leave; roster edits over approved leave ask first and are recorded on the request.
- `notifications`: the employee is notified when a day of their approved leave is changed on the roster.

## Impact

- **Database**: one migration. It redefines `leaves_annual_position`, `schedules_leave_and_loading`, `leaves_apply_to_roster`, `schedules_fill_office_days`, `schedules_apply_roster_pattern`, `set_schedule_cell`, `review_shift_change` and `leaves_get`, and adds one table and the edit check. No existing function changes its signature, so the site already live keeps working between the migration and the merge.
- **Front end**: `SchedulesPage`, `CellEditor`, the approvals panel, the leave detail panel, and the schedules route and service.
- **Existing data**: some balances will change on the day it goes live. A read-only check across all staff comes first, and HR reviews the list. Leave approved before approvals wrote to the roster (`on_roster = false`) keeps today's rule.
