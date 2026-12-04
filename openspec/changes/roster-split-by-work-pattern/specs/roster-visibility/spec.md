## REMOVED Requirements

### Requirement: Every signed-in user sees all active staff on the roster

**Reason**: Management decided in December 2026 that shift workers and
office-day staff do not see each other's roster. The other group's rows are
no longer returned at all.

**Migration**: Replaced by the four requirements added below. Staff who need
both groups are given the Management capability in Settings → Permissions.

## ADDED Requirements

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
