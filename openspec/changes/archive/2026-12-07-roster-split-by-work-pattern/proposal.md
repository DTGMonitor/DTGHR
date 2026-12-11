# The roster, split by work pattern

## Why

Management's feedback on the roster page, December 2026: shift workers have
no need to see the regular day workers' roster, and the day workers have no
need to see the shift workers'. It is to be a rule, so the other group's
days are not sent to the browser at all.

This reverses a change made seven weeks ago. Until 13 October 2026 the
roster was split this way. `roster-open-to-staff` opened it, because the
company then wanted everyone to see the whole roster, and noted that the
old split's reason had never been written down. This proposal records the
rule and its exceptions, so the next person to ask "why can't I see them"
has an answer.

It is not a rollback. Three things differ from the rule before October:

- finance loses its exception;
- the crew sees a back-up engineer who is covering their roster, which it
  never did;
- staff with the Management capability see both groups.

And two things October added stay: leave reasons and colleagues' leave
balances remain with administrators.

## What Changes

- **Staff see the published roster of their own work pattern only.** The
  rotating crew see the crew. Office-day staff see office-day staff. This
  covers the grid's name list, the rows, the totals, and direct reads of
  `shift_assignments`. A person always sees their own row.
- **A back-up engineer covering the roster shares it with the crew for that
  month.** In a published month where an office-day employee with the
  Back-up engineer capability holds a DS or NS day:
  - they see the crew's rows for that month (as before October);
  - the crew sees their row for that month (new).

  In any other month they are office-day staff like anyone else.
- **Staff with the Management capability see both groups.** Active staff
  only. They get no more than that: no former staff, no drafts, no leave
  list, no colleague's balance.
- **Finance has no exception.** A finance account sees what its own work
  pattern gives it. Payroll is unaffected: it counts shift days in the
  database, not through the viewer's access to the roster.
- **An account with no employee record sees no rows and no names**, as
  before October.
- **The roster page says why a back-up engineer's row is there.** The
  caption above the grid counts a covering back-up engineer as "Back-up",
  not "Office day".
- **Settings → Permissions describes the two capabilities as they now
  work**: Management adds both rosters, and Back-up engineer says the view
  is by month and goes both ways.
- **Unchanged:**
  - the director and the executive see everyone, former staff and drafts
    included;
  - former staff are visible to administrators only;
  - leave reasons go to administrators only, and a leave balance to its
    owner and administrators;
  - drafts, founders, hidden rows, who may edit, proposals and their
    review.

### Non-goals

- A per-person exception for line managers. Only the Management capability
  opens both groups (see the design's open question).
- Changing the dashboard. Its "who is on dayshift / night shift" line is
  already for management only.
- Hiding the leave codes on the grid from colleagues in the same group.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `roster-visibility`: the requirement that every signed-in user sees all
  active staff is removed. In its place: staff see their own work pattern,
  a covering back-up engineer and the crew see each other for that month,
  the Management capability sees both groups, and the name list carries
  names only for the people a viewer can be shown.

## Impact

- **Database:** one migration, dated after `20261203000100`.
  - `schedules_visible_employee_ids_for(schedule)` holds the rule for one
    month. `schedules_visible_employee_ids()` holds the rule for the name
    list.
  - `schedules_list_employees()`, the read policy on `shift_assignments`
    and `get_schedule_detail()` follow from those two with no change of
    their own.
- **Front end:**
  - `SchedulesPage`: the caption, and the comments that describe the open
    roster.
  - `SettingsPage`: the help text of Management and Back-up engineer.
- **Tests:** the visibility steps in `supabase/test/areas/schedules.test.mjs`
  go back to the split, with new steps for the crew seeing a covering
  back-up engineer, for Management, for finance, and for an account with no
  employee record.
- **People:**
  - office-day staff lose their only view of who is on shift, because the
    dashboard's crew line is for management;
  - staff were told in October that the roster shows everyone, so they need
    to be told it no longer does.
