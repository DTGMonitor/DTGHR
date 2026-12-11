## ADDED Requirements

### Requirement: A changed leave day notifies the employee
When an administrator's roster edit or an approved proposal takes a day off an approved leave that is on the roster, a `leave_day_changed` notification with tone `reminder` SHALL be written for the employee whose leave it is, naming the leave, each day with its code before and after, and who made the change. Its link SHALL open the leave request. The person making the change SHALL NOT be notified, and neither SHALL the employee when they raised the proposal themselves. An approved proposal SHALL write one notification per leave request, whatever the number of days.

#### Scenario: A leave day is changed
- **WHEN** an administrator changes one day of an employee's approved annual leave from AL to B
- **THEN** the employee gets one `leave_day_changed` notification naming the day, AL and B, and its link opens the request

#### Scenario: Several days in one proposal
- **WHEN** an administrator approves a colleague's proposal that changes two days of an employee's approved leave
- **THEN** the employee gets one notification listing both days

#### Scenario: The employee's own proposal
- **WHEN** an employee proposes changing a day of their own approved leave and it is approved
- **THEN** they get the proposal's decision notification and no `leave_day_changed` notification

#### Scenario: An administrator's own leave
- **WHEN** an administrator changes a day of their own approved leave
- **THEN** no `leave_day_changed` notification is written

#### Scenario: An edit that affects no leave
- **WHEN** an administrator changes a cell on a day with no approved leave
- **THEN** no notification is written
