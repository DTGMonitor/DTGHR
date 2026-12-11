# employee-profile Specification

## Purpose
What an employee record holds, who can read and change it, how staff ask for changes to their own details, how employee numbers are made, and how an employee's photo is stored and shown.
## Requirements
### Requirement: An employee record carries a full profile

The employee record SHALL hold personal details (date and place of birth,
gender, marital status, religion, PTKP tax status, address, personal email),
an emergency contact, the Indonesian statutory identifiers (NIK, NPWP, BPJS
Kesehatan, BPJS Ketenagakerjaan), a payroll bank account (bank, account
number, account holder), and employment details (employment type, contract
end date, level, work location and Schedule).

Creating a record SHALL require only first name, last name, work email,
department, position and joining date. Every other profile field SHALL be
optional, so a record is completed over time. A work email SHALL belong to
one record only.

The Schedule SHALL be either Office day or Roster, SHALL default to Office day,
and SHALL never be empty.

#### Scenario: Creating a record with the minimum

- **WHEN** the people admin creates an employee with first name, last name, work email, department, position and joining date
- **THEN** the record is created, every optional profile field is empty, and the Schedule is Office day

#### Scenario: A required field is missing

- **WHEN** the people admin creates an employee without a joining date
- **THEN** the record is refused and the required fields are named

#### Scenario: A work email already in use

- **WHEN** the people admin creates an employee with a work email another record has
- **THEN** the record is refused as a conflict

#### Scenario: Clearing the Schedule

- **WHEN** an edit sends an empty Schedule
- **THEN** the Schedule keeps its previous value

### Requirement: The profile is read by management and its owner, edited by the people admin

The system SHALL let every signed-in employee read their own full profile.

The system SHALL show the staff directory and other people's profiles only to
the director, the executives, holders of the people-admin flag and holders of
the Management role. It SHALL refuse everyone else, through the app and when
the employees table is read directly. Only the director and the executives
SHALL be able to list former staff.

The system SHALL accept changes to profile fields only from holders of the
people-admin flag. Being the director or an executive SHALL NOT be enough on
its own. The permission flags on a record SHALL change only at the director's
hand.

#### Scenario: Staff open their own profile

- **WHEN** an engineer opens their own profile
- **THEN** their full record is shown

#### Scenario: Staff open a colleague's profile

- **WHEN** an engineer without the Management role or the people-admin flag opens a colleague's profile or the directory
- **THEN** the request is refused, and they are told the directory is for management

#### Scenario: An employee edits their own record

- **WHEN** an employee without the people-admin flag submits a change to any profile field
- **THEN** the change is refused

#### Scenario: An executive without the flag edits a record

- **WHEN** an executive who does not hold the people-admin flag changes a colleague's phone number
- **THEN** the change is refused

#### Scenario: The people admin changes a permission

- **WHEN** a holder of the people-admin flag who is not the director changes a permission flag on a record
- **THEN** the change is refused, because only the director changes permissions

### Requirement: Staff ask for changes to their own details

The system SHALL let an employee ask for a change to one of these fields on
their own record: phone, personal email, address, marital status, PTKP status,
religion, the emergency contact, NIK, NPWP, the two BPJS numbers and the bank
details. Only one request per field SHALL be waiting at a time.

The director, the executives and holders of the people-admin flag SHALL review
requests. Approving SHALL write the requested value, unless the field has
changed since the request was raised. Declining SHALL need a reason. Only the
requester SHALL be able to cancel a request.

#### Scenario: Asking for a new phone number

- **WHEN** an engineer asks to change their phone number and the people admin approves
- **THEN** the record carries the new number

#### Scenario: The field changed in the meantime

- **WHEN** a reviewer approves a bank change after someone else changed the bank
- **THEN** the approval is refused and a fresh request is asked for

#### Scenario: A field that is not on the list

- **WHEN** an engineer asks to change their position
- **THEN** the request is refused

### Requirement: Salary figures are not held on the employee record

The profile SHALL carry the bank account a salary is paid into, and SHALL NOT
carry a salary or bonus amount. Pay figures SHALL live in separate records,
each with its own access rules.

#### Scenario: Reading a profile

- **WHEN** any user reads an employee profile
- **THEN** no salary or bonus amount is in the response

### Requirement: Employee numbers encode the joining year only

The system SHALL give each new record an employee number `DTG-YY-NNN`. `YY`
SHALL be the last two digits of the joining year. `NNN` SHALL be one more than
the highest number already used for that year, padded to at least three
digits.

Joining year is the only fact encoded, because it never changes.

#### Scenario: The first hire of a year

- **WHEN** an employee joining in 2027 is created and no 2027 number exists
- **THEN** their number is `DTG-27-001`

#### Scenario: A gap is not filled

- **WHEN** `DTG-27-001` and `DTG-27-003` exist, `DTG-27-002` does not, and a further 2027 employee is created
- **THEN** their number is `DTG-27-004`

### Requirement: The people admin may set an employee number by hand

The system SHALL let a holder of the people-admin flag replace an employee
number with any value that no other record uses. Generation SHALL skip numbers
whose sequence part is not all digits, rather than failing.

#### Scenario: A hand-written number is skipped by the generator

- **WHEN** `DTG-27-001` and a hand-entered `DTG-27-INTERN` exist, and a further 2027 employee is created
- **THEN** their number is `DTG-27-002`

#### Scenario: A number already in use

- **WHEN** the people admin sets a number that another record already has
- **THEN** the change is refused as a conflict

### Requirement: An employee may have a photo

The system SHALL store at most one photo per employee in the private
`employee-photos` storage bucket. The record SHALL hold only the photo's key.
Only holders of the people-admin flag SHALL upload, replace or remove a photo.
An upload SHALL be a non-empty JPEG, PNG or WebP of at most 2 MB.

Any active signed-in employee SHALL be able to see any employee's photo. The
app SHALL fetch it through the signed-in session, not a public link.

Before upload, the browser SHALL shrink an image that is over 1024 px or over
2 MB to at most 1024 px on its longest edge, saved as JPEG.

#### Scenario: No photo set

- **WHEN** an employee has no photo
- **THEN** the profile and the directory report that, and the app shows their initials

#### Scenario: An unsupported file

- **WHEN** the people admin uploads a file that is not JPEG, PNG or WebP
- **THEN** the upload is refused before anything is stored, and the refusal names the supported formats

#### Scenario: A photo too large

- **WHEN** an image is still over 2 MB after shrinking
- **THEN** the upload is refused

#### Scenario: Someone without the flag uploads

- **WHEN** an employee without the people-admin flag tries to upload or remove a photo
- **THEN** the request is refused

