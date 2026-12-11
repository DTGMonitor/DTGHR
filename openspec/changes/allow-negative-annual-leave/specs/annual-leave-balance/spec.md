## ADDED Requirements

### Requirement: Annual leave may be requested below zero

The system SHALL accept an annual leave request, and a roster proposal that
adds AL days, whatever the employee's annual leave balance, and SHALL NOT set a
lowest balance. The request SHALL go through the same approval as any other, by
the same approvers. A limit stored for another leave type SHALL still refuse a
request that exceeds it.

#### Scenario: A request larger than the balance
- **WHEN** an employee whose balance at 31 December is 1 day requests 3 days of
  annual leave
- **THEN** the request is created as pending and appears in the approver's queue

#### Scenario: A roster proposal larger than the balance
- **WHEN** an employee with no annual leave left at the end of the roster period
  proposes AL on one of their days
- **THEN** the proposal is created as pending

#### Scenario: Approving takes the balance below zero
- **WHEN** an approver who may approve the employee's leave approves a request for
  3 days against a balance of 1 day
- **THEN** the request is approved with no further step, and the balance shows -2

#### Scenario: Another leave type keeps its limit
- **WHEN** an employee with 5 days of study leave granted requests 6 days of study
  leave
- **THEN** the request is refused, naming the days remaining and requested

### Requirement: The employee is told the balance a request would leave

The leave request form SHALL show, for annual leave with dates chosen, the
balance the request would leave at 31 December of the year it starts in. When
that balance is below zero the form SHALL say so and that the approver decides,
and SHALL still let the employee send it. The roster SHALL warn in the same way
while AL days are being edited, using the balance at the end of the roster period.
A day already deducted as an AL cell SHALL NOT be deducted again in the form's
figure.

#### Scenario: The form shows a balance below zero
- **WHEN** an employee whose balance at 31 December is 1 day picks dates covering
  3 leave days
- **THEN** the form shows -2 at 31 December, says the approver decides, and the
  request can be sent

#### Scenario: Days already planned as AL
- **WHEN** the chosen dates cover 3 leave days, one of which already holds AL on
  the roster
- **THEN** the resulting balance is 2 days lower than the current one

#### Scenario: Leave next year
- **WHEN** an employee picks dates in January of next year
- **THEN** the resulting balance is as at 31 December of next year

#### Scenario: Another leave type
- **WHEN** the employee picks sick leave
- **THEN** no resulting annual balance is shown

### Requirement: The approver sees the balance a request would leave

The system SHALL show whoever may approve a pending annual leave request the
balance that approving it would leave, with the date it is as at, both in the
approval queue and on the opened request. For a pending roster proposal that adds
AL days, the system SHALL show administrators each affected employee's balance at
the end of the roster period if every pending day is approved, and SHALL NOT
return that balance to anyone else. A balance below zero SHALL stand out. The
figure SHALL NOT be shown once the request is decided.

#### Scenario: A request that goes below zero
- **WHEN** an approver opens the queue with a pending request for 3 days from an
  employee whose balance at 31 December is 1 day
- **THEN** the request shows -2 after approval, at 31 December, and stands out

#### Scenario: Same figure as the employee saw
- **WHEN** an employee sends a request and nothing else about their leave changes
- **THEN** the approver sees the same resulting balance the form showed

#### Scenario: Two requests pending
- **WHEN** an employee with 3 days has two pending requests for 3 days each, and
  the approver approves the first
- **THEN** the second shows -3 after approval

#### Scenario: A roster proposal
- **WHEN** an administrator opens the approvals panel with a proposal that adds
  two AL days for an employee with 1 day left at the end of the period
- **THEN** the proposal shows -1 for that employee, at the end of the period

#### Scenario: A colleague's balance in a shared proposal
- **WHEN** an employee who is not an administrator reads a proposal that holds
  their own row and a colleague's
- **THEN** the response carries no resulting balance for the colleague

#### Scenario: A decided request
- **WHEN** someone opens an annual request that has been approved
- **THEN** no resulting balance is shown on it
