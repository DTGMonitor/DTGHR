# Annual leave may go below zero, and the approver decides

## Why

An employee who asks for more annual leave than they have is turned away
before anyone can consider it. Whether to lend the days is the approver's
call, and the system makes it for them.

The block isn't consistent either:

- The Leave page checks the balance at 31 December. The roster checks it at
  the end of the roster period. The same days can pass on one and fail on
  the other.
- Pending requests aren't counted. Two requests that each fit can both be
  approved and take the balance below zero.
- An administrator editing the roster isn't checked at all.

The approver, meanwhile, sees no balance on a leave request. That was
acceptable while the system refused the request. It isn't once they decide.

## What Changes

- **A leave request is no longer refused for lack of annual leave.** It goes
  to the approver like any other. There is no floor.
- **A roster proposal is no longer refused for lack of annual leave.** The
  same rule applies to both routes.
- **The employee is told before sending.** The request form shows the
  balance the request would leave, and says so when it is below zero. The
  roster's edit bar still warns, but no longer says to ask a superuser.
- **The approver sees the balance the request would leave**, in the leave
  queue, in the request panel and in the roster's approvals panel. A
  balance below zero stands out.
- **The approval flow doesn't change.** The same people approve, and they
  need no extra step or permission for a request that goes below zero.

### Non-goals

- **Other leave types.** A stored limit, such as a study leave grant, still
  refuses a request that exceeds it. Those days are a fixed grant, not
  something earned back over time.
- **Recovering days from someone who leaves with a negative balance.**
  Payroll and offboarding don't read the leave balance today, and that stays
  so. The approver takes it into account when deciding.
- **Changing how the balance is worked out.** Accrual, and the days a
  request takes, stay as they are. A negative balance is earned back at one
  day a month and carries over the new year, as it already does.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `annual-leave-balance`: adds that annual leave may be requested below
  zero, that the employee is told the resulting balance, and that the
  approver is shown it. How days are deducted doesn't change.

## Impact

- **Database:** one new migration. It redefines `submit_leave_request`,
  `leaves_working_days`, `leaves_pending_approvals`,
  `propose_shift_changes` and `change_requests_json`, and adds a read for the
  request panel and three private helpers.
  No table or stored data changes.
- **Front end:** `LeaveRequestModal.tsx`, `LeavesPage.tsx`,
  `SchedulesPage.tsx`, `ApprovalsPanel.tsx`, and the leave and schedule
  types.
- **Tests:** two existing steps expect the refusal and must be changed, in
  `leaves.test.mjs` and `schedules.test.mjs`.
- **Who sees a balance:** everyone who can approve a person's leave will see
  that person's resulting balance on a pending annual request. This
  includes management, who don't see colleagues' balances on the roster.
