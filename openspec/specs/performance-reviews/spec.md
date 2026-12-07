# performance-reviews Specification

## Purpose
How a KPI scorecard is scored out of 130 against the role template, taken through the director-to-executive review chain to publication, and turned into the bonus multiplier and gate outcome that pay decisions use.
## Requirements
### Requirement: Scorecards are scored out of 130 using the documented factors

The system SHALL score a scorecard by giving each applicable KPI an effective weight, scaled so that the applicable weights sum to 100, and multiplying it by the factor for its rating. The factors SHALL be 0 → 0 %, 1 → 50 %, 2 → 75 %, 3 → 100 %, 4 → 115 % and 5 → 130 %. A rating SHALL be a whole number from 0 to 5. The total SHALL be rounded to two decimal places, so a scorecard rated 3 throughout totals 100 and one rated 5 throughout totals 130.

The system SHALL band a complete total by these inclusive lower bounds: 115 and above is Band 3 "Outstanding / Key Talent", 105 is 2H "Exceeds Expectations", 85 is 2M "Meets Expectations", 70 is 2L "Developing", and below 70 is Band 1 "Below Expectations".

#### Scenario: Every line meets target

- **WHEN** all ten KPIs are rated 3
- **THEN** the total is 100.0, the band code is "2M" and the label is "Meets Expectations"

#### Scenario: The worked example from the role documents

- **WHEN** a KPI weighted 20 % is rated 4 and the other nine are rated 3
- **THEN** that line contributes 23.0 points and the total is 103.0

#### Scenario: A band starts at its threshold

- **WHEN** one complete scorecard totals 85 and another 84.9
- **THEN** the first is band 2M and the second 2L

#### Scenario: A rating out of range

- **WHEN** a reviewer rates a line 7
- **THEN** the rating is refused

### Requirement: A not-applicable KPI redistributes its weight

The system SHALL exclude a KPI marked not applicable and scale the remaining weights back to 100, rather than scoring it zero. Marking a line not applicable SHALL clear any rating it had. A scorecard with every line not applicable SHALL total 0, carry no band and count as incomplete.

#### Scenario: A quiet period does not cost the employee

- **WHEN** on a Monitoring scorecard with every line rated 3, KPI 08 (weighted 5 %) is marked not applicable
- **THEN** the total is 100.0, not 95.0, and the remaining effective weights sum to 100

#### Scenario: A stale rating does not survive

- **WHEN** a line rated 5 is marked not applicable
- **THEN** its rating is cleared

### Requirement: An unfinished scorecard is not banded

The system SHALL withhold the band until every applicable KPI is rated, and SHALL report how many applicable lines are rated. The system SHALL refuse to submit a scorecard until it is complete.

#### Scenario: Three of ten rated

- **WHEN** three KPIs are rated and seven are not
- **THEN** no band is returned, and the scorecard reports 3 rated of 10 applicable

#### Scenario: Submitting too early

- **WHEN** the reviewer submits a scorecard with one of ten lines rated
- **THEN** the submission is refused with "9 lines still unrated"

### Requirement: Bonus tiers are distinct from performance bands

The system SHALL calculate a bonus multiplier from the total using the 2026 bonus workbook's tiers: below 85 → 0, 85 to below 95 → 0.5, 95 to below 105 → 1.0, 105 to below 115 → 1.25, 115 and above → 1.5. These are NOT the band thresholds. The recommended bonus SHALL be the target bonus amount times the multiplier.

The bonus figures SHALL apply only to an employee marked bonus-eligible. For anyone else, the target and recommended bonus SHALL be empty and the multiplier SHALL be worded neutrally ("Below target", "At target" and so on).

#### Scenario: Meets Expectations earning half a bonus

- **WHEN** a bonus-eligible employee's total is 90
- **THEN** the band is 2M "Meets Expectations" and the multiplier is 0.5, "Half of target bonus"

#### Scenario: An employee outside the bonus scheme

- **WHEN** the director reads the complete scorecard, totalling 100, of an employee who is not bonus-eligible
- **THEN** the multiplier is 1.0, labelled "At target", and no target or recommended bonus is returned

### Requirement: A failed gate blocks any KPI-linked reward

The system SHALL recommend no KPI-linked reward, whatever the score, while the scorecard is unfinished, while the critical/integrity gate is not cleared, or while the hard gate is raised. It SHALL state which of these blocked it.

#### Scenario: Perfect score, failed gate

- **WHEN** a scorecard totals 130 and the critical/integrity gate is not cleared
- **THEN** the multiplier is 0, no recommended bonus is returned, and the reason names the integrity gate

#### Scenario: Hard gate raised

- **WHEN** a scorecard totals 130 and the hard gate is raised
- **THEN** no recommended bonus is returned and the reason names the hard gate

### Requirement: Ratings lock on submission; reward figures do not

The system SHALL refuse changes to ratings, the assessor's comment and the hard gate once a scorecard is submitted, approved or published. The system SHALL accept the reward inputs (the critical/integrity gate, the target bonus amount and whether a bonus is available) at any status, from the named assessor or the named approver only, and never from the employee being reviewed. The scorecard SHALL NOT take salary figures; those belong to the salary review.

#### Scenario: Setting the reward after submission

- **WHEN** on a submitted scorecard the assessor changes a rating, then sets the target bonus amount and clears the gate
- **THEN** the rating change is refused and the reward changes are accepted

#### Scenario: Salary figures are ignored

- **WHEN** a reviewer sends a current basic salary and an increase percentage to a scorecard
- **THEN** neither is stored

### Requirement: The review chain is assessor then approver

Only the director and the executive SHALL be able to open, list or work on scorecards. A new scorecard SHALL name the director as assessor and the executive as approver; for the director's own scorecard the executive SHALL be both. Either the director or the executive SHALL be able to rate a draft or returned scorecard, and nobody SHALL rate their own. Only the named approver SHALL approve or return a scorecard, and only once it is submitted. Returning SHALL require a reason and SHALL send the scorecard back for editing.

#### Scenario: An assessor cannot approve their own assessment

- **WHEN** the director tries to approve a scorecard they assessed and submitted
- **THEN** the attempt is refused

#### Scenario: The director's own scorecard

- **WHEN** a scorecard is opened for the director
- **THEN** the executive is both assessor and approver, and the director cannot rate it, approve it or set its reward

#### Scenario: Returning without a reason

- **WHEN** the approver returns a submitted scorecard with a blank note, then with a note
- **THEN** the first attempt is refused, and the second sets the status to "returned" so it can be rated again

#### Scenario: Staff and finance cannot reach scorecards

- **WHEN** an employee or a finance account asks for the scorecard list
- **THEN** the request is refused

### Requirement: Not everyone is assessed

The system SHALL allow an employee to be marked as not requiring review, with a reason, and SHALL refuse to open a scorecard for them while the mark stands. Only the platform administrator SHALL change the mark. The system SHALL also refuse to open a scorecard for an employee with no KPI template, or a second scorecard for the same employee and period label.

#### Scenario: Opening a scorecard for a founder

- **WHEN** a reviewer opens a scorecard for an employee exempt with reason "Founder - not assessed"
- **THEN** the attempt is refused and the reason is returned

#### Scenario: No template assigned

- **WHEN** a reviewer opens a scorecard for an employee with no KPI template
- **THEN** the attempt is refused, asking for a template to be set first

### Requirement: Reward figures are shown only to the review chain

The system SHALL return the reward figures (multiplier, gate status, bonus availability, target and recommended bonus, salary figures and salary-review status) only to the director and the executive. Everyone else, including the employee being reviewed, SHALL receive the scorecard without them.

#### Scenario: An employee reads their own published scorecard

- **WHEN** an employee reads their published scorecard
- **THEN** the ratings, total and band are returned, and no bonus, multiplier or salary figure is returned

### Requirement: An approved scorecard reaches the employee only when published

The system SHALL let only the named approver publish a scorecard, and only once it is approved. The employee being reviewed SHALL see a scorecard only after it is published. Before then the system SHALL answer as if it did not exist.

#### Scenario: Approval alone does not release the scorecard

- **WHEN** the employee asks for a scorecard that is approved but not published
- **THEN** the answer is "Scorecard not found." and it is not in the employee's own list

#### Scenario: The approver publishes

- **WHEN** the assessor tries to publish an approved scorecard, then the approver publishes it
- **THEN** the assessor is refused, and after the approver's step the status is "published" and the employee can read it

### Requirement: Only the director withdraws or resets a signed-off scorecard

The system SHALL let only the director withdraw a published scorecard, which returns it to approved and hides it from the employee again. The system SHALL let only the director reset a scorecard to an empty draft, clearing its ratings, comments, hard gate and sign-off. Only the named assessor SHALL discard a scorecard, and an approved scorecard SHALL NOT be discarded.

#### Scenario: Withdrawing for correction

- **WHEN** the executive tries to withdraw a published scorecard, then the director withdraws it
- **THEN** the executive is refused, and after the director's step the status is "approved" and the employee can no longer read it

#### Scenario: Resetting an approved scorecard

- **WHEN** the director resets an approved scorecard
- **THEN** its status is "draft" and no line is rated

#### Scenario: Discarding

- **WHEN** the assessor discards an approved scorecard
- **THEN** the attempt is refused

