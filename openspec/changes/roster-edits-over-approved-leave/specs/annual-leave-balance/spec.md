## MODIFIED Requirements

### Requirement: The annual balance takes leave days only

The system SHALL deduct from an employee's annual leave balance each distinct date
that is either a roster cell holding AL or a day charged through an approved annual
leave request. The same count SHALL be used by the leave balance card, the dashboard
and the roster's balance column.

For a request that is on the roster, a day SHALL be charged through the request only
when the employee has no roster cell on that day and the day is a leave day. Where a
cell exists, the cell SHALL decide: AL is deducted, any other code is not.

For a request approved before approvals wrote to the roster, each leave day inside it
SHALL be deducted whatever the cell holds.

Weekends, Break days and national holidays inside a request SHALL NOT be deducted
unless the roster holds AL on them.

#### Scenario: A request across a weekend
- **WHEN** an office worker's annual leave from Friday to Monday is approved
- **THEN** the balance goes down by 2 days, the same as the days requested

#### Scenario: A rotating crew member's Break days
- **WHEN** an approved annual request for a crew member spans 4 DS days and 4 B days
- **THEN** the balance goes down by 4 days

#### Scenario: A date counted once
- **WHEN** a date is both an AL cell and inside an approved annual request
- **THEN** it is deducted once

#### Scenario: Leave approved before go-live
- **WHEN** an annual request approved before this change spans a weekend
- **THEN** its weekend days stop being deducted, and the balance rises by that many days

#### Scenario: A leave day changed on the roster
- **WHEN** an approved annual request is on the roster for three days and an
  administrator changes one of its AL cells to SL, SP, B or a working code
- **THEN** 2 days are deducted, for office staff and for the crew alike

#### Scenario: An annual day moved on the roster
- **WHEN** an approved annual day's cell is changed from AL to B and the next day's
  cell is set to AL
- **THEN** 1 day is deducted, not 2

#### Scenario: A leave day whose cell is cleared
- **WHEN** an administrator clears the cell of a weekday inside an approved annual request
- **THEN** that day is still deducted

#### Scenario: Leave in a month with no roster yet
- **WHEN** an approved annual request covers two weekdays in a month that has no cells
- **THEN** 2 days are deducted

#### Scenario: An older request keeps its count
- **WHEN** an annual request approved before approvals wrote to the roster covers two
  days whose cells hold DS
- **THEN** 2 days are deducted
