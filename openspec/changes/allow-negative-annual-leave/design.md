# Design

## Context

The annual balance is computed on read and never stored. It is the opening
balance plus accrual, less each distinct date that is an AL cell or a leave
day in an approved annual request. It can already be negative, and the
roster already draws a negative in gold.

Two functions refuse a request:

| Function | Latest definition | Balance checked at |
|---|---|---|
| `submit_leave_request` | `20260930000800` | 31 December of the start year |
| `propose_shift_changes` (non-administrators) | `20260926000400` | end of the roster period |

Leave is approved by an administrator, management or the person's manager.
Roster proposals are approved by administrators only.

## Goals / Non-Goals

**Goals:**
- The approver decides, knowing the balance.
- Employee and approver see the same figure for a request.

**Non-Goals:**
- A floor, an extra approval step, or a separate permission.
- Any change to accrual, to the days charged, or to other leave types.

## Decisions

### 1. Remove the checks, and don't make them a setting

The annual branch goes from `submit_leave_request`, and the cap goes from
`propose_shift_changes`. The branch for other leave types stays.

*Alternative:* a configurable floor. Rejected: the decision is no floor, and
a setting nobody uses is one more thing to explain.

### 2. The server works out the resulting balance

A new helper, `leaves_annual_after(employee, start, end)`, returns the
balance after the request and the date it is as at:

- It starts from `leaves_annual_position` at 31 December of the start year.
  This is the figure the old check used, and the one the Leave page shows
  as the year-end balance.
- It takes off each day approval would charge: a leave day
  (`leaves_is_leave_day`) with no cell, or one whose working cell becomes AL.
  A day up to that date that already holds AL has already been deducted.
- It returns nothing for founders, who carry no balance.

The browser can't subtract `days_requested` from the balance itself. It
would count planned AL days twice, and it only holds the current year's
balance, which is wrong for a request in January.

A request across the new year is charged in full against its start year, as
the old check did. This can show a lower figure than the person will have by
then, never a higher one.

### 3. Where the figure is returned

| Function | Returns | For |
|---|---|---|
| `leaves_working_days` | `annual_after`, `annual_after_at` beside the days | the form, for the caller only |
| `leaves_pending_approvals` | the same, per annual request | the approver's queue |
| `leaves_request_balance` (new) | the same, for one pending annual request | the panel |

The panel reads its figure with a separate call, not through `leaves_get`,
because `roster-edits-over-approved-leave` redefines that function. This way
the two migrations share no function, and neither can undo the other. If the
call fails, the panel says the balance could not be worked out.

It is not added to `leave_request_json`. That function also feeds lists and
responses where a balance has no place. The queue and the new function both
limit who can see the request.

Once a request is decided, the figure is no longer returned: an approved
request is already in the balance, so taking it off again would be wrong.

### 4. Roster proposals use the roster's own figure

For a pending proposal that adds AL days, `change_requests_json` returns,
per employee, the balance at the end of the roster period if every pending
day is approved. That is the figure in the grid's balance column, so the
panel and the grid agree.

It is returned to administrators only. An employee can see a proposal that
touches their row, and it may hold colleagues' rows too. The
`roster-visibility` spec keeps colleagues' balances from them. The employee
already sees their own figure in the edit bar.

*Alternative:* use 31 December in both places. Rejected: the panel would
disagree with the column beside it. Each figure is shown with its date
instead.

### 5. Below zero reads as an exception, not an error

Use gold, as the roster column does, not red. The form's Submit button stays
enabled. Suggested wording:

- Form: "This takes your annual leave to -2.00 at 31 December 2026. You can
  still send it; your approver decides."
- Approver: "-2.00 after approval, at 31 December 2026".

## Risks / Trade-offs

- **[An employee has several requests pending]** → Each figure covers one
  request plus what is already approved. The queue reloads after each
  decision, so the next figure includes the last approval. The other
  requests are visible in the same queue.
- **[A balance runs far below zero]** → Accepted: there is no floor. The
  approver sees the figure every time.
- **[Someone leaves owing days]** → Accepted and left to the approver. Tell
  HR that nothing recovers these days automatically.
- **[The queue computes a balance per row]** → Pages hold at most 50
  requests and the staff is small.
- **[`roster-edits-over-approved-leave` ships around the same time]** → The
  migrations share no function. This one is dated later and reads the balance
  through functions the other keeps compatible. Both edit the leave panel, the
  approvals panel and `SchedulesPage.tsx`, in different places. That change
  lets an existing cell decide whether a day is charged, and
  `leaves_annual_after` already follows that rule. Until it lands, the figure
  can differ from the balance for an office worker whose weekday cell is
  neither a working code nor AL.

## Migration Plan

1. Run "Deploy database" from the pull request's branch, dry run first.
2. Merge, which deploys the site.

Between the two steps the old site works: the added fields are ignored and
requests below zero are accepted. The approver won't see the balance until
the site is out, so merge soon after.

**Rollback:** a new migration restoring the two checks. Requests already
approved stay approved.

## Open Questions

None.
