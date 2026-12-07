# Design: the roster, split by work pattern

## Context

Two functions decide whose rows a viewer sees. Since `20261013000100` both
return every active employee to any signed-in user, and `null` (everyone,
former staff included) to an administrator.

```
 schedules_visible_employee_ids()            ──▶ schedules_list_employees()   names on the grid
                                             ──▶ schedules_can_see_employee() (no caller left)

 schedules_visible_employee_ids_for(schedule) ──▶ schedules_can_see_cell()    read policy on shift_assignments
                                             ──▶ get_schedule_detail()        rows, totals
```

`get_schedule_detail()` also gates two personal fields on `is_admin()`: the
leave list, and every leave balance but the viewer's own. Those gates are
separate from the row rule and stay.

The page (`SchedulesPage`) loads the name list once, loads one month's
detail at a time, and for a non-administrator draws only the names that
have cells in that month. Each totals row carries `work_pattern`, and the
caption above the grid counts rows by it.

What the rule looked like before October, for reference:
`schedules_visible_employee_ids_for` in `20261012000100`. A viewer saw the
rows of their own work pattern; a back-up engineer also saw the crew in a
month where they held a field-day cell; finance saw both groups.

Checked while designing:

- Every function that reads `shift_assignments` is `security definer`:
  payroll's shift days, the leave functions, the dashboard. None of them
  depends on what the viewer may see. No screen and no edge function reads
  the table directly.
- No test suite replays a migration that defines either visibility
  function. `shift_code_rules.test.mjs` runs `20261012000100`, but only to
  watch it refuse and roll back.
- The dashboard's crew line (`on_duty`) is already limited to
  administrators and the Management capability.

## Goals / Non-Goals

**Goals:**

- A non-administrator without the Management capability is sent only the
  rows of their own work pattern, by every route: the page, the name list
  and a direct read of the table.
- A covering back-up engineer and the crew see each other for that month.
- The Management capability sees both groups, and nothing else new.
- One small migration: the two root functions change, and nothing that
  reads them does.

**Non-Goals:**

- The leave-list and balance gates, drafts, former staff, founders, hidden
  rows, editing and proposals.
- A rule for line managers (`employees.manager_id`).
- The dashboard.
- Dropping `schedules_can_see_employee()`, which has had no caller since
  `20260928000600`.

## Decisions

### 1. The rule: you see a row in a month when you share a group with it

There are two groups, the crew (`work_pattern = 'roster'`) and the office
(`'office_day'`). A person is in the group of their work pattern. A back-up
engineer who covers the roster in a month is in both groups for that month.

"Covers the month" means all three of: active, holds the Back-up engineer
capability (`is_backup_engineer`), and has at least one cell in that
schedule whose code is a field day (`shift_codes.is_field_day`, today DS
and NS).

`schedules_visible_employee_ids_for(p_schedule_id)` becomes:

| Viewer | Returns |
|---|---|
| administrator | `null` (everyone) |
| no employee record | empty |
| holds Management (`is_management_role`) | all active employees |
| crew | active crew, plus every back-up engineer covering this month |
| office-day | active office-day staff |
| back-up engineer covering this month | active office-day staff and active crew |

The viewer's own id is always added, so a deactivated person with a login
still sees their own row.

One private helper answers "does this employee cover this schedule". It is
asked once about the viewer and once per back-up engineer, so the two
directions cannot drift apart.

Alternatives considered:

- **Re-run the old function bodies.** They carry the finance exception and
  lack both the Management branch and the crew's view of a back-up
  engineer. Re-running `20261012000100` as a whole would also put back the
  `get_schedule_detail()` that returns leave reasons to everyone.
- **Filter on the page only.** The other group's days would still be sent
  to the browser, which is what the rule forbids.
- **A field-day cell alone, without the capability.** A DS typed on the
  wrong row would open the crew's roster to that person for the month. The
  capability is HR's deliberate choice, and it was required before October.

### 2. The crew sees a covering back-up engineer's whole row

Visibility is by row. In a covering month the crew gets every day of the
back-up engineer's row, office days included.

The alternative was to show only the DS and NS days. That needs a filter on
cells in the read policy, in the detail and in the totals, where there is
one on rows today. A half-empty row also reads as a mistake, and the office
days say when the person is back at the office.

### 3. The name list is not by month

`schedules_visible_employee_ids()` takes no schedule, and
`schedules_list_employees()` is loaded once per page. It becomes:

| Viewer | Returns |
|---|---|
| administrator | `null` |
| no employee record | empty |
| holds Management | all active employees |
| crew | active crew, plus the active back-up engineers |
| office-day | active office-day staff |
| back-up engineer | active office-day staff and active crew |

So the list is the month rule with the month taken out: a crew member is
given the back-up engineers' names in every month, and a back-up engineer
the crew's. These are names and positions only. The page draws a row only
for a name that has cells in the month, and the cells follow the month
rule.

This is what the back-up engineer's list did before October ("the roster's
name list still carries the crew, names only", `20260928000600`). It holds
because every id the month rule can return is also in this list. A test
pins that.

The alternative was a list per schedule, reloaded with each month. It
changes the page's loading and the pattern generator's list for the sake of
hiding the names of colleagues in a company this size.

### 4. Management is the capability, and it opens rows only

The branch reads `is_management_role` on the viewer's employee record: the
"Management" tick in Settings → Permissions. The same flag already opens
the staff directory, the leave queue for everyone and the dashboard's crew
line.

It returns active employees, not `null`, so former staff stay with
administrators. `get_schedule_detail()` is not touched, so a manager who is
not an administrator still gets an empty leave list and no colleague's
balance.

### 5. Finance has no branch

The finance exception existed "to price payroll". Payroll does not read the
roster through the viewer (see Context), so nothing replaces it. A finance
account that also holds Management sees both groups through that
capability.

### 6. The page: a caption that explains the extra row

For a crew viewer in a covering month, the back-up engineer's row arrives
with `work_pattern: "office_day"`. The caption would read "Roster · 5
Office day · 1", which looks like a leak.

The caption counts an office-day row as **Back-up** when the name list
marks the person a back-up engineer and the row holds a field-day code this
month. The page already has both facts: `is_backup_engineer` on the name
list, and `is_field_day` from `useShiftCodes`. It is the same test the
database applies, so the label appears exactly when the rule does. Office
viewers and administrators get the same label in a covering month.

Row order is unchanged: crew first, then office-day rows, so the back-up
engineer sits below the crew.

No type changes. The comments in `SchedulesPage` that describe the open
roster are rewritten.

### 7. Settings says what the capabilities do

- **Management:** the help text gains that it sees both the crew's and the
  office-day staff's roster.
- **Back-up engineer:** "adds the rotating crew's schedule to their view"
  becomes: in a month they hold a shift, they see the crew's roster and the
  crew sees theirs.

### 8. Tests

In `supabase/test/areas/schedules.test.mjs`:

- The three steps that pin the open roster go back to the split. Their
  earlier form is in git at `8f203fb^`.
- The finance step flips: an office-day finance account sees no crew.
- New steps: the crew sees a covering back-up engineer by the detail and by
  a direct read, and not in another month or without the capability;
  Management sees both groups but no former staff, no leave list and no
  colleague's balance; the name lists per decision 3; an account with no
  employee record gets nothing.
- The balance step compares the office viewer with Lintang, who is crew and
  will no longer be in that viewer's response. It needs a colleague in the
  same group (Nessy).

## Risks / Trade-offs

- **[This is the second reversal in three months]** → The reason, who asked
  and each exception are written in the proposal and the spec. The rule
  lives in one pair of functions, so a further change stays small.
- **[Office-day staff lose every view of who is on shift]** → The
  dashboard's crew line is for management. This is the rule working as
  asked. Anyone who needs both groups is given Management.
- **[A line manager without Management cannot see a report in the other
  group]** → Open question below. The leave queue still works for them; it
  does not go through the roster.
- **[Until the migration is pushed, the roster stays open]** → Vercel ships
  the front end at merge, and migrations are pushed by hand. The new front
  end works on the old database, so nothing breaks in between, but the rule
  is not in force until the push.
- **[A work pattern is the person's current one]** → Someone who moves from
  the crew to the office takes their past months with them: old crew months
  are then seen by the office and not by the crew. Accepted; it was so
  before October.
- **[`20261203000100` may reach live after this one]** → If
  `purchasing-pages` merges later, its migration is dated before one
  already live and needs `db push --include-all`. The two touch different
  functions.

## Migration Plan

1. Branch from an up-to-date `main`. One migration,
   `20261204000100_roster_split_by_work_pattern.sql`, in a single
   `begin; … commit;`, safe to re-run. It redefines the two visibility
   functions and adds the helper. It does not touch
   `get_schedule_detail()`.
2. `npm run test:db` and `npm run build`.
3. Push the branch and hand over the compare link with the pull request
   text.
4. The moment it is merged, push the migration by hand from `main`:
   migrations enabled in `config.toml` for the push only,
   `migration list --remote`, `db push --remote --dry-run`, then the push.
5. Check on live with an office-day account and a crew account.
6. Tell staff.

**Rollback:** a new migration that re-applies the two visibility functions
from `20261013000100`.

## Open Questions

- **Line managers.** Does anyone manage a person in the other group without
  holding Management? If so, either they are given Management (which also
  opens the directory and everyone's leave), or a later change lets a line
  manager see their own reports' rows. This design does the first and adds
  nothing for the second.
