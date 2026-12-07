## ADDED Requirements

### Requirement: Purchases open on pages
Every view of a purchase SHALL be a page with its own address, and SHALL NOT be a panel over the list:
- `/purchasing/requests/new`: a new request;
- `/purchasing/requests/<id>`: the requester's page for their request;
- `/purchasing/register/<id>`: the handling page, for finance, the director and Peter;
- `/purchasing/check/<id>`: the checker's page.

The lists (My requests, To check, Register and Approvals) SHALL stay on `/purchasing`. A row SHALL open the page that belongs to its list: My requests the requester's page, To check the checker's page, Register and Approvals the handling page. Each page SHALL offer the way back to its list. A page opened for a purchase that does not exist, or that the caller may not open on that page, SHALL say the purchase could not be found and offer the way back to the lists.

An address of the earlier form, `/purchasing?open=<id>`, SHALL take the caller to a page for that purchase: the first of these that applies.
1. The requester's page, when it is their own draft.
2. The checker's page, when they are its checker and the order is waiting for its delivery.
3. The handling page, when they are finance, the director or Peter.
4. The requester's page, when they are its requester.
5. The checker's page, when they are its checker.

When none applies, the lists SHALL show with a message that the purchase could not be found.

#### Scenario: A row opens a page
- **WHEN** Rina opens `PR-0001` from My requests
- **THEN** the address is `/purchasing/requests/<its id>` and the page shows her request, not a panel over the list

#### Scenario: A link sent before this change
- **WHEN** finance opens `/purchasing?open=<id>` from an older notification for Rina's `PR-0001`
- **THEN** they land on `/purchasing/register/<id>`

#### Scenario: Old link, own request
- **WHEN** Rina opens `/purchasing?open=<id>` from an older email about her `PR-0001`
- **THEN** she lands on `/purchasing/requests/<id>`

#### Scenario: Not theirs
- **WHEN** Ana, who is neither requester nor checker, opens `/purchasing/requests/<id>` for Rina's request
- **THEN** the page says the purchase could not be found and offers the way back to the lists

### Requirement: The request is filled in on one page
The request form SHALL be a page. It SHALL hold everything a request needs: the title, what it is for, the date needed, the requested items with their notes, the urgent section, and the attachments. It SHALL offer "Save draft" and "Submit to finance". Submitting SHALL save the request, store its attachments and submit it in one action. A draft SHALL open on the same page for editing. A request that finance returned SHALL open as the form, with finance's note above it. Once the request is submitted, the same address SHALL show the tracking view (see "The requester tracks progress by milestone").

The form SHALL tell the requester that anything at or below the petty-cash limit, naming the limit, is bought from petty cash and needs no request.

The requester SHALL be able to choose files on the form before the request has been saved. Those files SHALL be stored when the request is saved or submitted. When a file can't be stored, the request SHALL still be saved as a draft, the page SHALL name the file that failed, and the request SHALL NOT be submitted.

Leaving the page SHALL NOT lose what was typed. The page SHALL keep the unsaved text for the rest of the browser session, restore it when the requester comes back to the same request, say that it did, and offer to discard it. Files chosen but not yet stored are not kept, and the page SHALL say that they need choosing again. The kept text SHALL be removed when the request is saved, submitted or discarded, and when the requester signs out.

#### Scenario: Submitted in one go
- **WHEN** Rina fills in a new request with two items, attaches a specification sheet, and presses "Submit to finance"
- **THEN** the request is `submitted` with both items and the file, and the page shows her progress bar

#### Scenario: Urgent with the screenshot
- **WHEN** Rina marks a new request urgent by WhatsApp, attaches the screenshot with the urgent section's button, and submits
- **THEN** the request is `submitted` and the screenshot is on it as `approval_evidence`

#### Scenario: Left half-way
- **WHEN** Rina types a title and two items on a new request, opens another page from the sidebar, and comes back to New request
- **THEN** the title and both items are there, and the page says it restored what she was typing

#### Scenario: A file can't be stored
- **WHEN** Rina submits a new request with two files and one of them is refused as too large
- **THEN** the request is saved as a draft with the other file, the page names the refused file, and the request is not submitted

#### Scenario: Returned for a change
- **WHEN** finance returns Rina's request with the note "Add the model number"
- **THEN** her page for it shows the form with that note above it

### Requirement: The handling page asks for each step's documents
The handling page SHALL show, for one purchase: the request as the requester wrote it (the items and their notes), the purchase lines, the summary, the purchase file, the full history, and the step the caller may take now. On wide screens the purchase lines SHALL be edited in a table.

Each step SHALL offer the documents it needs by name, with no list of kinds to choose from:
- registering without budget: the approver's written exception (`budget_exception`);
- sourcing: a quote (`quote`), the comparison sheet (`comparison`) and the draft contract (`contract`);
- matching: the invoice (`invoice`) and the tax invoice (`tax_invoice`).

Finance SHALL also be able to attach any other document to the purchase file, choosing its kind. The page SHALL offer only kinds the server accepts at that stage (see "One file per purchase").

While a purchase is `submitted` or `sourcing`, and the amount to be approved (or, before one is set, an estimated total above zero) is at or below the petty-cash limit, the handling page SHALL point that out to finance. Nothing SHALL be refused because of it.

#### Scenario: A quote from the sourcing step
- **WHEN** finance presses "Add a quote" on a purchase in `sourcing` and chooses a file
- **THEN** the file is on the purchase as a `quote`, and finance was not asked for a kind

#### Scenario: Small amount pointed out, not refused
- **WHEN** finance sets an amount to be approved of 400,000 on a purchase in `sourcing`, with the petty-cash limit at 500,000
- **THEN** the page says the amount is at or below the petty-cash limit, and the purchase can still be sent for approval

## MODIFIED Requirements

### Requirement: Finance registers the request
Finance SHALL act on a `submitted` request in one of these ways:
- **register it:** the request gets the next reference `PR-<number>`, zero-padded to four digits. References SHALL never repeat or change. Finance SHALL record that budget is available (a required yes), MAY set the cost code, and the purchase lines are created from the requested items. The request moves to `sourcing`;
- **return it to the requester with a note:** it goes back to `draft`;
- **decline it with a reason:** for a request that does not belong in this flow, for example one small enough for petty cash. The reason SHALL be required. The request moves to `cancelled`, which is final, and its history records it as declined.

Petty cash SHALL NOT be a state or an action of a purchase. A purchase that was closed as petty cash before this requirement SHALL read as a declined one, with the reason "Closed as petty cash".

A request whose budget is not available SHALL NOT be registered. Finance SHALL either return it, or record Peter's written exception as a note and a document before registering it.

#### Scenario: Registered
- **WHEN** finance registers Rina's request, which is the first one, ticking budget available with cost code `OPS-2026`
- **THEN** it is `PR-0001` in `sourcing`, and its history shows `submitted` and `registered`

#### Scenario: Too small for a purchase
- **WHEN** finance declines a submitted request with the reason "Under the petty-cash limit: buy it from petty cash"
- **THEN** it is `cancelled`, it can't be changed again, and its history shows `declined` with that reason

#### Scenario: Declining needs a reason
- **WHEN** finance declines a submitted request with no reason
- **THEN** the request is refused with a validation error

#### Scenario: Only a submitted request is declined
- **WHEN** finance tries to decline a purchase in `sourcing`
- **THEN** the request is refused, and cancelling it with a reason goes through instead

#### Scenario: Closed as petty cash earlier
- **WHEN** a request was closed as petty cash before this requirement
- **THEN** it is `cancelled`, its requester sees "Declined" with the reason "Closed as petty cash", and its history still shows that it was closed as petty cash

### Requirement: One file per purchase
Each purchase SHALL keep its documents, each with a kind: `request`, `quote`, `comparison`, `contract`, `approval_evidence`, `budget_exception`, `delivery_photo`, `delivery_note`, `invoice`, `tax_invoice` or `other`.
- The requester SHALL add documents while the request is `draft` or `submitted`. They SHALL NOT be asked for a kind: a file attached to the request is recorded as `request`, and the screenshot attached in the urgent section as `approval_evidence`.
- Finance SHALL add documents of any kind from the handling page, while the purchase is neither a draft, `paid` nor `cancelled`.
- The checker SHALL add `delivery_photo` and `delivery_note` while recording the GRN.

What a person may attach SHALL follow the page they are on, not their role. Someone from finance on the requester's page of their own request SHALL attach as a requester does. Each copy of a purchase SHALL list the kinds its viewer may attach from that page, and the page SHALL offer no others.

A document SHALL be removable only by the person who added it, and only while the purchase is `draft`, `submitted` or `sourcing`. Files SHALL be stored privately and read only by people who can see the purchase.

#### Scenario: Quotes are kept
- **WHEN** finance tries to remove a quote after the purchase was sent for approval
- **THEN** the request is refused with a validation error

#### Scenario: Someone from finance attaches to their own request
- **WHEN** Himawan, who is finance, attaches a file to his own draft from the request page
- **THEN** it is recorded as `request`, and the page did not ask him for a kind

#### Scenario: A quote on a draft
- **WHEN** someone from finance tries to attach a `quote` to their own draft
- **THEN** the request is refused

### Requirement: Append-only purchase history
Every action on a purchase SHALL record an event with the actor, the time, the status before and after, and a note where one was given. The events cover: created, submitted, returned, registered, declined, quote added, vendor chosen, sent for approval, approved, sent back, rejected, urgent confirmed, ordered, checker changed, GRN accepted, delivery rejected, amount review asked, amount approved, amount declined, matched, paid and cancelled. Events SHALL NOT be edited or deleted. They SHALL be listed in the order they were written. An event recorded as "closed as petty cash" before this requirement SHALL stay in the history and read as it did.

#### Scenario: Full trail
- **WHEN** `PR-0001` has gone from request to payment
- **THEN** its history reads, in order: created, submitted, registered, quote added, vendor chosen, sent for approval, approved, ordered, GRN accepted, matched, paid

#### Scenario: Declined
- **WHEN** finance declines a submitted request
- **THEN** its history reads, in order: created, submitted, declined

### Requirement: Who sees what
What a person sees of a purchase SHALL follow the page they open it from, and each page SHALL be open only to the people it is for.
- **The register and the handling page:** finance, the director and Peter SHALL see every purchase in full.
- **My requests and the requester's page:** the requester, whatever their role, SHALL follow their purchase in general terms only (see "The requester tracks progress by milestone"). They SHALL see their requested items as they wrote them, and SHALL NOT see:
  - finance's purchase lines or specifications;
  - the vendor;
  - any amount;
  - the checker;
  - the quotes, comparison, contract, invoice or tax documents;
  - the finance request;
  - the detailed history.
- **To check and the checker's page:** the checker, whatever their role, SHALL see each purchase they are named on, with its lines, quantities, vendor and order number, without prices.
- Everyone else SHALL get "not found".
- The register SHALL let full viewers filter by status, tier, vendor, requester, urgent, late entry, self-approved and related party, and search by PR number, PO number and title.

Someone who holds more than one of these on the same purchase, for example a finance user who raised the request or Peter named as its checker, SHALL get each page's own copy. Each copy SHALL list the pages its viewer may open for that purchase, and each page SHALL link to the others.

Each purchase SHALL carry the actions the caller may take next from that page: the requester's page only the requester's actions, the handling page only finance's and the approver's, and the checker's page only the checker's.

#### Scenario: Checker sees no prices
- **WHEN** Budi opens `PO-0001` as its checker
- **THEN** he sees the lines and quantities and no unit prices, amounts or quotes

#### Scenario: Requester sees no vendor, amounts or checker
- **WHEN** Rina opens her purchase `PR-0001`, which is ordered from PT Sinar for 14,800,000 with Budi as checker
- **THEN** she sees its milestone "Ordered", her requested items ("laptop" × 1, "peripherals" × 1) and the order number, and her copy contains no purchase lines, no vendor, no amount, no checker, and only the documents she attached herself

#### Scenario: Colleague
- **WHEN** Ana, who is neither requester nor checker, opens `PR-0001`
- **THEN** the request is refused as not found

#### Scenario: Someone from finance follows their own request
- **WHEN** Himawan, who is finance, opens his own purchase `PR-0002` from My requests
- **THEN** he sees its progress bar and his requested items, his copy contains no purchase lines, vendor, amount or checker, it carries only a requester's actions, and the page links to `PR-0002` in the register

#### Scenario: The same purchase from the register
- **WHEN** Himawan opens `PR-0002` from the register
- **THEN** he sees it in full with finance's actions, and none of the requester's

#### Scenario: The approver as checker
- **WHEN** Peter is named checker of `PO-0003` and opens it from To check
- **THEN** he sees the lines and quantities without prices, and the goods received form

### Requirement: The requester tracks progress by milestone
The requester's copy SHALL show a progress bar with five milestones, and the date each was reached:

| Milestone | Statuses |
|---|---|
| Submitted | `submitted`, `sourcing`, `awaiting_approval` |
| Approved | `approved` |
| Ordered | `ordered` |
| Delivered | `received`, `amount_review`, `matched` |
| Done | `paid` |

A purchase that has left the path SHALL show its outcome instead: "Returned to you" (`draft` after a return, with finance's note), "Declined" (declined by finance, with the reason), "Not approved" (rejected, with the reason), or "Cancelled" (with the reason). A rejected delivery SHALL keep the purchase at "Ordered". The requester's history SHALL list only the milestones and the outcomes, each with its date. The notes it shows SHALL be only those addressed to the requester: a return, a decline, a rejection or a cancellation. The tracking view SHALL be the same whatever the requester's role.

#### Scenario: Waiting on approval looks like review
- **WHEN** Rina's purchase is in `sourcing` or `awaiting_approval`
- **THEN** her progress bar shows "Submitted" reached and "Approved" not yet reached, and nothing about quotes or the approver

#### Scenario: In payment looks delivered
- **WHEN** Rina's purchase is `matched`
- **THEN** her progress bar shows "Delivered" as the latest milestone, and nothing about the payment

#### Scenario: Redelivery
- **WHEN** the checker rejects the delivery of Rina's purchase
- **THEN** her progress bar still shows "Ordered"

#### Scenario: Declined
- **WHEN** finance declines Rina's request with the reason "Under the petty-cash limit: buy it from petty cash"
- **THEN** her page shows "Declined" with that reason, and "Submitted" as the last milestone reached
