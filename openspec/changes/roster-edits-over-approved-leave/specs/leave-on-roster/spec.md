## MODIFIED Requirements

### Requirement: Approving a leave puts it on the roster

When a leave request is approved, the system SHALL mark it as on the roster and,
for each day in its range that is a leave day, SHALL replace every existing roster
cell of that employee on that day which holds a working code (DS, NS, C, D, TW, T)
with the leave type's code, remembering the code it replaced. Where the leave type's
code is not AL, a cell holding AL SHALL be replaced and remembered in the same way.

#### Scenario: A rostered crew member's sick leave
- **WHEN** a request for sick leave on two days rostered DS is approved
- **THEN** both cells become SL

#### Scenario: Days that are not leave days are left alone
- **WHEN** an approved request spans a day rostered B, O or PH
- **THEN** that cell keeps its code

#### Scenario: Days without a cell
- **WHEN** an approved request covers days for which no roster cell exists yet
- **THEN** no cell is created on approval

#### Scenario: Payroll and the dashboard see the leave
- **WHEN** a crew member's DS days are replaced by an approved leave in a published month
- **THEN** payroll's roster shift days for that month no longer count those days,
  and the dashboard lists the person as away rather than on shift on those days

#### Scenario: Sick leave over annual days
- **WHEN** a request for sick leave is approved on three days whose cells hold AL
- **THEN** the cells become SL and the annual balance rises by 3 days

#### Scenario: Cancelling sick leave that replaced annual days
- **WHEN** that sick leave is then cancelled
- **THEN** the cells hold AL again and the annual balance goes back down by 3 days

### Requirement: Months generated later pick up approved leave

The roster generator and the office-day fill SHALL write approved leave into the months
they build. When either writes a working code on a day covered by an approved leave
request that is on the roster, the system SHALL write the leave type's code
instead and remember the code it would have written. Overwriting a month SHALL NOT
remove such leave.

#### Scenario: A month generated after the approval
- **WHEN** a leave is approved for days in a month that has no roster yet, and the
  month is then generated
- **THEN** the leave days hold the leave code and the other days follow the pattern

#### Scenario: Regenerating a month keeps the leave
- **WHEN** a month holding leave cells is regenerated with overwrite on
- **THEN** the leave cells still hold the leave code

#### Scenario: An office month filled after the approval
- **WHEN** an office worker's annual leave is approved for two weekdays in a month that
  does not exist yet, and the month is then created and filled
- **THEN** those two days hold AL, the other weekdays hold D, and 2 days are deducted
  from the annual balance

#### Scenario: Cancelling leave the fill wrote
- **WHEN** that leave is then cancelled
- **THEN** both days hold D

### Requirement: Leave days are decided by one rule

The system SHALL decide leave days by a single rule. The days a leave request is
charged when it is submitted, the days written to the roster when it is approved, and
the days taken from the annual balance where the roster has no cell SHALL all be decided
by the same rule: for a rotating crew member on a rostered day, the cell holds a code
marked working or leave in `shift_codes`; otherwise, the day is Monday to Friday and not
a national holiday. Once a leave is on the roster, an existing cell decides whether the
day is taken from the annual balance (see `annual-leave-balance`).

#### Scenario: Charged days equal written days
- **WHEN** a request is approved for a range covering rostered and unrostered days
- **THEN** the number of days whose cells were written, plus the number of
  unrostered leave days, equals the request's days requested

#### Scenario: A permitted absence is not charged
- **WHEN** a request covers a rostered day that holds ST, which is away but neither
  working nor leave
- **THEN** that day is not charged

## ADDED Requirements

### Requirement: A roster edit that affects leave asks first

Before saving an administrator's roster edit, the roster screen SHALL ask for
confirmation when the edit changes the employee's annual balance, or when it takes a day
off an approved leave: the date is inside the leave, the cell holds the leave's code or is
empty on a leave day, and the new code is different. The question SHALL name the employee,
the approved leave with its type and dates where there is one, and the annual balance
before and after. The balance SHALL be the one the roster's Annual column shows for the
open period. An employee who carries no annual balance SHALL be shown none.

Going back SHALL save nothing. Confirming SHALL save the edit: the system SHALL NOT block it.
The same question SHALL be asked when an administrator approves a staff proposal holding
such days, with one balance per employee for all the days being approved.

Only an administrator SHALL be able to run the check, and the check SHALL write nothing.

#### Scenario: Changing a day of approved annual leave
- **WHEN** an administrator changes 7 December from AL to B for an employee with approved
  annual leave on that day and a balance of 1
- **THEN** the screen names the approved annual leave on 7 December, shows the balance
  going from 1 to 2, and saves only after confirmation

#### Scenario: Entering AL with no request
- **WHEN** an administrator sets a D cell to AL and no leave request covers the day
- **THEN** the screen says that no request covers it and shows the balance going down by 1

#### Scenario: Changing a day of sick leave
- **WHEN** an administrator changes an SL cell to DS inside an approved sick leave
- **THEN** the screen names the sick leave and shows the annual balance as unchanged

#### Scenario: Clearing a day of annual leave
- **WHEN** an administrator clears an AL cell inside an approved annual request
- **THEN** the screen says the day stays charged to annual leave

#### Scenario: An ordinary edit
- **WHEN** an administrator changes DS to NS on a day with no approved leave
- **THEN** the edit is saved without a question

#### Scenario: Going back
- **WHEN** the administrator goes back from the question
- **THEN** the cell keeps its code and nothing is recorded

#### Scenario: A proposal that moves an annual day
- **WHEN** an administrator approves a proposal changing one AL day to DS and another DS
  day to AL
- **THEN** the screen names the approved leave affected and shows the balance as unchanged

#### Scenario: The check fails
- **WHEN** the check cannot be completed
- **THEN** the edit is not saved and the error is shown

#### Scenario: Staff cannot run the check
- **WHEN** an employee who is not an administrator calls the check
- **THEN** it is refused

### Requirement: A changed leave day is recorded on the request

The system SHALL record each day taken off an approved leave. When an administrator's edit
or an approved proposal changes such a day on a leave that is on the roster, it SHALL record on the request the date, the leave's code, the
new code, who changed it and when. A later change to the same day SHALL update the record.
Returning the cell to the leave's code, by hand or by regenerating the month, SHALL remove
it. The request's dates, days requested and status SHALL NOT change.

The leave request's detail panel SHALL list these days to everyone who may open the request.
The activity log entry of an administrator's cell edit SHALL name the employee, the code
before and after, and the approved leave it affected where there is one.

#### Scenario: The panel shows the change
- **WHEN** an administrator changes one day of an approved annual leave from AL to SP
- **THEN** the request's panel shows that day as changed from AL to SP, by whom and when,
  and the request is still approved with the same dates

#### Scenario: Changed twice
- **WHEN** the same day is then changed from SP to B
- **THEN** the panel shows one entry for the day, from AL to B

#### Scenario: Changed back
- **WHEN** the day is then set back to AL
- **THEN** the panel lists no changed day

#### Scenario: The log names the employee
- **WHEN** an administrator changes a cell
- **THEN** the activity log entry names the employee, the date, the code before and the
  code after

### Requirement: Going live repairs office months filled over approved leave

On deployment, the system SHALL write the leave's code to each cell of an office-day
employee that holds a working code on a leave day of an approved leave on the roster, where
the leave has no record of having written that day, and SHALL remember the code it replaced.
A cell the leave wrote and a person changed afterwards SHALL keep its code. Running the
migration again SHALL change nothing more.

#### Scenario: A month filled over the leave
- **WHEN** the fill wrote D on a day of annual leave approved earlier, and the migration runs
- **THEN** the cell holds AL and the day is deducted once

#### Scenario: A day changed by hand
- **WHEN** approval wrote AL, an administrator changed the cell to D, and the migration runs
- **THEN** the cell still holds D and the day is not deducted
