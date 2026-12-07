# roster-visibility Specification

## Purpose
Who sees which rows of the roster, and which personal data it carries to whom: staff see the published roster of their own work pattern (the crew or the office-day staff), a back-up engineer covering the roster in a month and the crew see each other for that month, and the Management capability sees both groups; former staff, leave reasons and colleagues' leave balances stay with administrators (and each person's own balance with them). The group is the Schedule set on each employee's profile, so a person filed in the wrong group shows up on the wrong side.
## Requirements
### Requirement: Former staff are visible to administrators only

The system SHALL show rows and cells of inactive employees only to
administrators, except that a person SHALL always see their own row.

#### Scenario: A leaver on the roster
- **WHEN** a non-administrator opens a month that holds cells of an inactive
  employee
- **THEN** that employee's row is not shown

#### Scenario: An administrator sees the leaver
- **WHEN** an administrator opens the same month
- **THEN** the inactive employee's row is shown

### Requirement: Leave reasons are visible to administrators only

The system SHALL return the list of approved leave requests, with their leave
types, in the schedule detail only to administrators. Other viewers SHALL receive
an empty list.

#### Scenario: A colleague's leave type
- **WHEN** a non-administrator loads a month in which a colleague has approved
  maternity leave
- **THEN** the response carries no leave list entry for that colleague, and the
  roster shows only the leave code on the cells

### Requirement: Leave balances are visible to their owner and administrators only

The system SHALL fill in the annual leave balance in the roster totals only on
the viewer's own row, unless the viewer is an administrator, who SHALL see every
balance. Other rows SHALL carry no balance, and the grid SHALL show a dash there
rather than a number.

#### Scenario: Own balance
- **WHEN** an employee opens a month
- **THEN** their own row shows their remaining annual leave

#### Scenario: A colleague's balance
- **WHEN** an employee opens a month
- **THEN** every colleague's row shows a dash where the balance would be

#### Scenario: An administrator
- **WHEN** an administrator opens a month
- **THEN** every row shows that person's balance

### Requirement: Staff see the roster of their own work pattern

The system SHALL show a signed-in user who is neither an administrator nor a
holder of the Management capability the published roster rows, totals and cells
of active staff whose work pattern is the same as their own, and SHALL NOT show
them rows of the other work pattern, except as the back-up engineer requirement
provides. Direct reads of roster cells SHALL follow the same rule. A finance
account SHALL have no exception to it. A person SHALL always see their own row.
An account with no employee record SHALL see no rows.

#### Scenario: An office worker does not see the crew
- **WHEN** an office-day employee opens a published month
- **THEN** the office-day staff's rows and cells are shown, and no row of the
  rotating crew

#### Scenario: A crew member does not see the office
- **WHEN** a rotating crew member opens a published month in which no back-up
  engineer holds a shift
- **THEN** the crew's rows and cells are shown, and no office-day row

#### Scenario: Reading the cells directly
- **WHEN** a rotating crew member reads `shift_assignments` through the API
- **THEN** only cells of rows they are shown on the roster page are returned,
  in published months only

#### Scenario: Finance on office days
- **WHEN** a finance account whose employee record is office-day opens a
  published month
- **THEN** no row of the rotating crew is shown

#### Scenario: Own row
- **WHEN** an employee opens a published month that holds their cells
- **THEN** their own row is shown

#### Scenario: An account with no employee record
- **WHEN** a signed-in account linked to no employee record opens a published
  month
- **THEN** no rows are shown

### Requirement: A back-up engineer covering the roster shares it with the crew for that month

The system SHALL treat an active office-day employee as covering a published
month when they hold the Back-up engineer capability and have at least one cell
in that month with a field-day code (DS or NS); both SHALL be required. For a
month they cover, the system SHALL show that employee the rotating crew's rows,
and SHALL show the rotating crew that employee's whole row. In every other month
the back-up engineer SHALL see, and be seen by, office-day staff only.

#### Scenario: The back-up engineer sees the crew in a month they cover
- **WHEN** a back-up engineer opens a published month in which they hold two NS
  days
- **THEN** the crew's rows are shown alongside the office-day staff

#### Scenario: The crew sees the back-up engineer in a month they cover
- **WHEN** a rotating crew member opens that same month
- **THEN** the back-up engineer's row is shown with all of its days, office days
  included, and no other office-day row

#### Scenario: A month the back-up engineer does not cover
- **WHEN** the back-up engineer holds only office days in a published month
- **THEN** they see no crew row for that month, and the crew sees no row of
  theirs

#### Scenario: A shift day without the capability
- **WHEN** an office-day employee without the Back-up engineer capability holds
  a DS day in a published month
- **THEN** they see no crew row for that month, and the crew sees no row of
  theirs

#### Scenario: Reading the cells directly
- **WHEN** a rotating crew member reads `shift_assignments` through the API for
  a month a back-up engineer covers, and for a month they do not
- **THEN** the back-up engineer's cells are returned for the first month and
  not for the second

### Requirement: The Management capability sees both work patterns

The system SHALL show a signed-in user who holds the Management capability the
published roster rows, totals and cells of every active staff member, whatever
either person's work pattern. The capability SHALL NOT open former staff, draft
periods, the leave list or colleagues' leave balances.

#### Scenario: An office-day manager sees the crew
- **WHEN** an office-day employee holding the Management capability opens a
  published month
- **THEN** the rotating crew's rows and cells are shown alongside the office-day
  staff

#### Scenario: Former staff stay hidden
- **WHEN** that manager, who is not an administrator, opens a month that holds
  cells of an inactive employee
- **THEN** that employee's row is not shown

#### Scenario: No leave reasons and no balances
- **WHEN** that manager loads a month in which a colleague has approved leave
- **THEN** the response carries an empty leave list, and no leave balance on
  any row but the manager's own

### Requirement: The grid's name list carries only the people a viewer can be shown

The system SHALL limit the roster grid's name list, for a user who is neither an
administrator nor a holder of the Management capability, to active staff of the
viewer's own work pattern; for a rotating crew member, also the active back-up
engineers; and for a back-up engineer, also the rotating crew. The list SHALL
NOT depend on the month, and SHALL carry a name, a position, a work pattern and
the back-up flag, and nothing of anyone's days. It SHALL be empty for an account
with no employee record. For holders of the Management capability it SHALL be
limited to active staff.

#### Scenario: An office worker's list
- **WHEN** an office-day employee loads the name list
- **THEN** it holds the office-day staff and no member of the rotating crew

#### Scenario: A crew member's list
- **WHEN** a rotating crew member loads the name list
- **THEN** it holds the crew and the back-up engineers, and no other office-day
  employee

#### Scenario: A name without a row
- **WHEN** a rotating crew member opens a published month a back-up engineer
  does not cover
- **THEN** the back-up engineer's name is in the list, none of their cells are
  returned, and the grid draws no row for them

#### Scenario: An account with no employee record
- **WHEN** a signed-in account linked to no employee record loads the name list
- **THEN** it is empty

