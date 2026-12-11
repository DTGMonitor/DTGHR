# access-roles Specification

## Purpose
What each of the four roles (director, executive, finance, employee) can approve or read: leave decisions, KPI scorecards, salary reviews, payroll and the staff directory. Who assigns the roles is in role-assignment.
## Requirements
### Requirement: Four roles, not an administrator flag

The system SHALL give every account exactly one of four roles: `director`, `executive`, `finance` or `employee`. An account created without a role SHALL be an `employee`. Authority SHALL come from the role. The legacy `is_superuser` column SHALL stay in step with the role: true for `director` and `executive`, false for the others. The administrator check SHALL cover the director and the executive. Running the platform itself SHALL be the director's alone. A deactivated login SHALL hold no role in these checks.

#### Scenario: A new account is an employee
- **WHEN** an account is created for an employee, or a person signs in for the first time
- **THEN** its role is `employee`, `is_superuser` is false, and it has no administrator capability

#### Scenario: The executive is an administrator, not the platform administrator
- **WHEN** the executive's permissions are checked
- **THEN** the administrator check is true and the platform administrator check is false

#### Scenario: Finance is not an administrator
- **WHEN** a finance account's permissions are checked
- **THEN** the administrator check is false and `is_superuser` is false

#### Scenario: The flag follows the role
- **WHEN** an account's role changes
- **THEN** `is_superuser` is set from the new role; and when only `is_superuser` is flipped, an employee becomes a director or a director becomes an employee, and `executive` or `finance` is never inferred

### Requirement: Leave takes one signature, and a decision stands

The system SHALL settle a leave request with a single approval or rejection. It SHALL accept that decision from the director, the executive, anyone with the management flag, or the requester's named manager. Nobody SHALL decide their own request, the director included. Approve and reject SHALL act only on a pending request. Nobody SHALL reopen an approved or rejected request, the executive included. Each decision SHALL be written to the activity log against the request.

#### Scenario: One signature settles it
- **WHEN** the director approves an employee's pending leave request
- **THEN** the request is approved outright and no longer appears in any approver's pending queue

#### Scenario: A decision stands
- **WHEN** the executive rejects a request that has already been approved
- **THEN** the attempt is refused and the request stays approved

#### Scenario: Nobody decides their own leave
- **WHEN** the director approves their own leave request
- **THEN** it is refused with "You cannot approve your own leave.", and someone in management can approve it instead

#### Scenario: The named manager approves
- **WHEN** an employee's named manager approves that employee's pending request
- **THEN** the request is approved

#### Scenario: Nobody else may decide
- **WHEN** a finance or employee account that is neither in management nor the requester's named manager tries to approve leave
- **THEN** the attempt is refused

### Requirement: Compensation and performance need both signatures

The system SHALL require two signatures in sequence, with the executive signing last, for a KPI scorecard, a salary review and a monthly payroll run. None of them SHALL be final on the first signature alone. Nobody SHALL sign off their own scorecard or salary review.

- KPI scorecard: the director assesses and submits. The executive, as the named approver, approves it or returns it with a note. Only the approver publishes an approved scorecard to the employee. On the director's own scorecard the executive both assesses and approves.
- Salary review: the director drafts it, with its effective date, and submits it. Only the executive approves it, or declines it back to draft with a reason.
- Payroll run: finance prepares and submits it. The director reviews it. Only then may the executive approve it.

#### Scenario: One signature is not enough
- **WHEN** the director submits a fully rated scorecard
- **THEN** its status is `submitted`, the director's attempt to approve it is refused, and the employee cannot see it

#### Scenario: The executive completes the chain
- **WHEN** the executive approves that scorecard
- **THEN** its status is `approved` with the approval time recorded, and the employee sees it only once the executive publishes it

#### Scenario: The director's own review
- **WHEN** a scorecard is opened for the director
- **THEN** the executive is both its assessor and its approver, and the director cannot edit it, approve it or set its reward figures

#### Scenario: A salary review waits on the executive
- **WHEN** the director submits a salary review and the executive approves it
- **THEN** the director could not approve it in between, the approver and time are recorded, and its proposed amount becomes the person's current salary on the Salary page

#### Scenario: Payroll is signed twice
- **WHEN** finance submits a payroll run
- **THEN** it waits on the director, the executive's attempt to approve it before the director's review is refused, and after that review the executive approves it and the run is locked

### Requirement: Finance handles payroll, not people or appraisals

The system SHALL let the finance role read and prepare the monthly payroll run and open other people's payslips. Finance SHALL NOT review or approve a payroll run. The finance role SHALL NOT, on its own, give access to salary reviews, KPI scorecards, the staff directory, account creation or leave approval. A finance account that also holds the management flag, the people-admin flag or a named-manager link SHALL get what that flag or link gives, as any account does.

#### Scenario: Finance prepares payroll
- **WHEN** finance opens a draft payroll run
- **THEN** it can read and edit the lines and submit the run, and its attempt to review or approve the run is refused

#### Scenario: Finance opens a payslip
- **WHEN** finance opens another person's payslip
- **THEN** the payslip is served

#### Scenario: Finance cannot read salary reviews
- **WHEN** a finance account calls any salary review function
- **THEN** it is answered "Not found"

#### Scenario: Finance cannot read the assessment
- **WHEN** a finance account asks for KPI scorecards
- **THEN** it is refused with "Performance scorecards are not available on this account." and no rating, comment or reward figure is returned

#### Scenario: Finance cannot act on people
- **WHEN** a finance account with no extra flags tries to read the staff directory, create an account, add or edit an employee, or approve leave for someone it does not manage
- **THEN** each attempt is refused

