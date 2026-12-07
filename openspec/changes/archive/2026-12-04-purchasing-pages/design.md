# Design: purchasing on pages

## Context

- **What is live.** The purchasing flow (`20261017000100_purchasing_flow.sql`,
  archived as `2026-11-24-add-purchasing-flow`) runs request → register →
  sourcing → approval → order → goods received → match → payment. Every rule
  lives in `purchases_*` functions; the front end only offers what each
  purchase's `can` list allows.
- **Where the three complaints come from in the code:**
  - `Drawer` is `max-w-xl` (576 px) and closes on an overlay click or Escape.
    `RequestForm.tsx` and the 1,228-line `PurchaseDrawer.tsx` both live in
    it, finance's line editor included.
  - `purchases_shape(r)` chooses the copy by role first: a full viewer
    (finance, director, executive) always gets `full`, even on their own
    request. `purchases_can(r)` then returns every action the person has in
    any capacity, mixed together.
  - `attachable()` in the drawer offers finance all 11 document kinds at
    any status, while `purchases_doc_kinds(r)` allows only three on their
    own draft. The page offers what the server refuses.
  - `purchases_close_petty_cash` and the `petty_cash` status are the
    petty-cash exit.
- **Two things the server does that the spec never said:**
  - `purchases_cancel` lets finance cancel at `submitted`, though no button
    offers it and the spec lists `sourcing` to `ordered`;
  - a requester may attach kind `other`.
- **Constraints:**
  - The app uses `BrowserRouter`, so React Router's `useBlocker` (data
    routers only) is not available.
  - `assets.test.mjs` replays the purchasing migration, which puts the old
    function definitions back for every suite that runs after it.
  - Vercel deploys the front end when the pull request merges; the
    migration is pushed by hand. The two never land at the same moment.
  - Notifications already stored, and emails already sent, link to
    `/purchasing?open=<id>`.

## Goals / Non-Goals

**Goals:**

- Nobody loses a half-written request, and nobody fills one in inside a
  576 px panel.
- One requesting experience for every role, enforced by the server and not
  only by what the page hides.
- The page never offers an action or a document kind the server refuses.
- Petty cash is not a state of a purchase.
- Every link already sent keeps working.
- The old front end keeps working against the new database for the minutes
  between the push and the merge, so the site is never down for it.

**Non-Goals:**

- The vendor list's drawers, the petty cash book, any purchasing rule, and
  the app's router. See the proposal.

## Decisions

### 1. Three pages, and the lists stay

| Address | Component | View asked of the server |
|---|---|---|
| `/purchasing` | `PurchasingPage` (lists, vendors, settings) | per tab |
| `/purchasing/requests/new` | `PurchaseRequestPage` | none yet |
| `/purchasing/requests/:id` | `PurchaseRequestPage` | `requester` |
| `/purchasing/register/:id` | `PurchaseHandlingPage` | `full` |
| `/purchasing/check/:id` | `PurchaseCheckPage` | `checker` |

Rows in the lists become links. Each page has a back link to its list tab
(`/purchasing?tab=mine`, `check`, `register`), and shows "could not be
found" with that link when the server answers `PT404`.

The approver decides on the handling page: the Approvals tab is a filter of
the register, and the approver's copy is the full one. A separate approval
page would show the same thing.

*Alternative: a wider drawer or a modal.* It fixes the width and nothing
else: no address, still dismissed by a stray click unless the shared
`Drawer` changes for every area, and still two layers deep for the line
editor.

### 2. The view is asked for, and checked on the server

The page says which view it wants; the server decides whether the caller
may have it.

```
 purchases_views(r)            which views the caller holds on this purchase
   requester   r.requester_id = auth.uid()
   full        finance, director or executive
   checker     r.checker_id = auth.uid(), from 'ordered' onwards

 purchases_view(r, p_view)     the view to serve
   p_view given    -> p_view if the caller holds it, otherwise null (PT404)
   p_view null     -> purchases_shape(r), unchanged: role first
```

- `purchases_get(p_id, p_view default null)` replaces `purchases_get(p_id)`.
- `purchases_mine()` always serialises as `requester`, and
  `purchases_to_check()` always as `checker`. `purchases_list()` already
  serialises as `full`.
- The serialised copy gains `views` (what `purchases_views` returned), so a
  page can link to the caller's other pages.

Keeping role-first as the default when no view is given is what keeps the
change small. Each function returns the copy of the page it belongs to:

| Functions | Returns |
|---|---|
| `purchases_create`, `_update`, `_submit` | `requester` (redefined: short) |
| `purchases_cancel` | `requester` for the requester's own cancel, `full` for finance's |
| `purchases_receive` | `checker` (redefined whole; only its two returns change) |
| `purchases_document_add`, `_delete` | the view passed in `p_view` |
| every finance and approver function | `purchases_get(id)`: the default, which is `full` for them. **Not redefined.** |

`purchases_document_get` and `purchases_storage_can_read` allow a file when
any view the caller holds shows it. They no longer depend on one shape.

*Alternative: hide things on the page only.* The server would still send
finance's full copy to the request page, `can` would still mix the two
capacities, and the attach mismatch would stay. The requester's view is
also what the spec promises, so it should be what the server sends.

*Alternative: one function per view* (`purchases_get_as_requester`, …).
More surface for the same check.

The requester's view is not a security boundary for a full viewer: they can
open the same purchase in the register. It is the same *experience*.

### 3. Actions and document kinds belong to a view

- `purchases_can(r, p_view)` replaces `purchases_can(r)`:
  - `requester`: `edit`, `delete`, `submit`, `cancel`, `add_document`, by
    status, as now;
  - `full`: finance's and the approver's actions by role and status, as
    now, with `decline` in place of `close_petty_cash`;
  - `checker`: `receive`, `add_document`.
- `purchases_doc_kinds(r, p_view)`:
  - `requester`: `request`, `approval_evidence` while `draft` or
    `submitted` (`other` is dropped; existing rows stay);
  - `full`: all 11 for finance while the purchase is neither a draft,
    `paid` nor `cancelled`;
  - `checker`: `delivery_photo`, `delivery_note` while `ordered`.
- `purchases_doc_kinds(r)` stays as the union over the caller's views. The
  storage insert policy uses it, since a storage policy can't know the page.
- The copy gains `attachable`: the kinds for its view. The client's
  `attachable()` mirror is deleted, so the page can't drift from the server
  again.

### 4. The request page

One component for a new request, a draft, and a submitted request.

```
 ← My requests
 New purchase request
 Say what you need in general terms. Finance finds the vendor and the price.
 Anything up to Rp 500.000 is bought from petty cash and needs no request.

 What is needed   [ Site kit for the Morowali job                    ]
 Why              [                                                  ]
 Needed by        [ 12 Dec 2026 ]

 Items
 ┌───────────────────────────────────────────────────────────────────┐
 │ Item [ laptop        ]  Qty [ 1 ]                              🗑 │
 │ Note [ at least 16 GB RAM, for the monitoring software          ] │
 └───────────────────────────────────────────────────────────────────┘
 + Add an item

 Attachments
   spec-sheet.pdf   will be attached when you save               remove
 [ Attach a file ]

 ☐ Urgent: the approver has already said yes by WhatsApp or phone
     How [ WhatsApp ▾ ]   When [ 3 Dec 2026 08:00 ]
     [ Attach the screenshot ]

 [ Submit to finance ]   [ Save draft ]   Discard
```

- **Width:** `max-w-3xl`, a single column. It is a form, not a dashboard.
- **Saving.** "Save draft" creates or updates the draft and uploads the
  files chosen so far. On a new request the address is replaced with
  `/purchasing/requests/<id>` once the draft exists.
- **Submitting** is three calls in order: save, upload, submit. Any one
  failing stops the rest:
  - save refused: nothing changed; the message is shown;
  - a file refused: the draft is saved with the files that did go up, the
    page names the one that failed, and nothing is submitted;
  - submit refused: the draft is saved and the message is shown.

  What the server refuses at submit, the page says first and in plain
  words, before anything is sent: no item, an urgent approval with no time
  or a time in the future, a WhatsApp approval with no screenshot, a phone
  approval with no note. The server's own messages name the field
  (`urgent_approved_at: …`), which is no way to talk to a requester.
- **Files before the draft exists.** A file's storage path starts with the
  purchase id, and the storage policy checks the purchase, so a file can't
  go up before the draft exists. Chosen files wait in the page's state and
  are listed as "will be attached when you save". On an existing draft a
  chosen file goes up at once.
- **No kinds.** "Attach a file" records `request`. "Attach the screenshot",
  inside the urgent section, records `approval_evidence`.
- **After submit** the page shows the tracking view: progress bar, outcome,
  requested items, the requester's own attachments, milestone history,
  "Attach a file" and "Cancel request" while `submitted`. A full viewer also
  gets "Open in the register".
- **Returned.** A draft whose outcome is `returned` shows finance's note
  above the form.

*Alternative: saving the draft silently when the first file is chosen.*
Choosing a file would then fail on an unrelated problem (a blank title, a
quantity of zero), and would leave drafts behind that nobody meant to
create.

### 5. Typed text is kept, not guarded

The form's text fields are written to `sessionStorage` as they change, under
a key made of the user id and the request (`new` or its id). Coming back to
the page restores them, with a line saying so and a "Discard" link. The
entry is removed on save, submit, discard and sign-out.

- It covers every way of leaving: the sidebar, the back button, a reload, a
  mistyped address.
- `sessionStorage` is per tab and gone when the tab closes, so nothing
  lingers on a shared computer beyond the session. Sign-out clears it too.
- Files can't be kept this way. The stash records their names, and the
  restored page says which ones to choose again.
- Storage may be unavailable (private windows, blocked site data): every
  read and write is wrapped, and the form works without it.

*Alternative: block navigation with a confirm.* `useBlocker` needs a data
router; moving the app to one touches every route for one form.
`beforeunload` alone covers a reload or a closed tab, not the sidebar.

*Alternative: autosave the draft on the server.* It creates drafts nobody
asked for and makes "Discard" mean deleting something.

### 6. Old addresses forward

`PurchasingPage` still reads `?open=<id>`. Instead of opening a drawer, it
fetches the purchase with no view (the role-first default), works out the
page from the copy's `views` and status, and replaces the address:

1. own draft → the request page;
2. checker and `ordered` → the check page;
3. `full` in `views` → the handling page;
4. `requester` in `views` → the request page;
5. `checker` in `views` → the check page.

A `PT404` leaves the lists showing, with "could not be found". The rule
lives in one function (`pageFor(purchase)`), which the cross-links on each
page also use.

Stored notifications are not rewritten. The forward handles them, and
emails already sent can't be rewritten anyway.

### 7. Petty cash out, decline in

- **New `purchases_decline(p_id, p_reason)`:** finance only, `submitted`
  only, reason required. It sets `cancelled`, `cancel_reason` and
  `cancelled_at`, writes a `declined` event (`submitted` → `cancelled`),
  settles `purchase_submitted`, and sends the requester `purchase_closed`
  ("Declined: …", with the reason).
- **A status of its own is not needed.** A declined request is a cancelled
  one that finance ended before registering it. The event kind tells them
  apart, the same way a `rejected` event already tells "Not approved" from
  "Cancelled".
- **`purchases_milestone`** returns the outcome `declined` when the purchase
  is `cancelled` and has a `declined` event, or an old `petty_cash` event.
- **`purchases_cancel`** stops accepting finance at `submitted`. Finance's
  cancel is `sourcing` to `ordered`, as the spec has always said, so the
  requester's and finance's cancel never overlap and the function knows
  which copy to return.
- **`purchases_close_petty_cash(uuid, numeric)` is dropped.**
- **Existing rows.** `update purchases set status = 'cancelled',
  cancel_reason = coalesce(cancel_reason, 'Closed as petty cash'),
  cancelled_at = coalesce(cancelled_at, updated_at) where status =
  'petty_cash'`, then the status check is replaced without `petty_cash`.
  The `petty_cash` events stay: the history is append-only, and
  `EVENT_LABEL` keeps their label.
- **The hint is the page's.** The handling page compares the amount to be
  approved (or the estimated total, when above zero) with
  `settings.petty_cash_limit` while the purchase is `submitted` or
  `sourcing`, and shows a note with the Decline or Cancel action beside
  it. The server refuses nothing: the procedure routes urgent, related-party
  and sole-source purchases through this flow at any value, and the tier
  counts the vendor's month.
- **A ready-made reason.** The decline dialog offers "Under the petty-cash
  limit: buy it from petty cash and bring the receipt to finance" to fill
  in with one click. Finance can write anything else.

*Alternative: refuse amounts at or below the limit.* Wrong for the cases
above, and the requester gives no prices, so the amount is only known after
finance has done the work.

### 8. The handling page

```
 ← Register        PR-0007 · Site kit        [Sourcing] [Urgent]
 ┌─────────────────────────┬───────────────────────────────────────────┐
 │ The request             │ The step now: sourcing                    │
 │  Reza · needed 12 Dec   │  Vendor [ PT Sinar ▾ ]  Amount [        ] │
 │  why …                  │  Lines                                    │
 │  laptop × 1             │  ┌──────┬───────────┬─────┬─────┬───────┐ │
 │   at least 16 GB RAM    │  │ Type │ What      │ Qty │ Unit│ Price │ │
 │  peripherals × 1        │  ├──────┼───────────┼─────┼─────┼───────┤ │
 │   Logitech wireless     │  │ …    │ …         │ …   │ …   │ …     │ │
 │ Summary                 │  └──────┴───────────┴─────┴─────┴───────┘ │
 │ The purchase file       │  [Add a quote] [Comparison] [Contract]    │
 │  quote.pdf  …           │  Still missing: 1 quote                   │
 │  [Attach other ▾]       │  [Send for approval]        Cancel        │
 │ History                 │                                           │
 └─────────────────────────┴───────────────────────────────────────────┘
```

- **Two columns from `xl`:** the request, summary, file and history on the
  left (20rem); the step on the right, which is where the wide things are.
  Below `xl` they stack: what was asked for, the step, then the summary,
  the file and the history, because nobody registers or approves a request
  before reading it. Not from `lg`: with the sidebar open, a 1024 px window
  leaves 736 px of page, and two columns of that put the step back in a
  box narrower than the drawer was.
- **The line editor** is a table when its own box is at least 41rem wide,
  and today's stacked cards when it is narrower. Same rows, same
  `LineInput`. It follows its box and not the window (a CSS container
  query, in `index.css`, since Tailwind 3 has no container variants without
  a plugin), because the same editor fills the page below `xl` and sits
  beside the request above it. In a table the type is a select instead of
  three buttons, and each line shows its amount under the unit price. The
  price field holds Rp 1.250.000.000 in the table and Rp 125.000.000 on a
  360 px phone.
- **The lines, read-only,** appear once finance has written some. On a
  phone the type moves under the description, so the quantity and the
  amount stay on the screen for the approver and the checker.
- **Whose step it is.** When the caller has no step (the director, the
  approver outside their own steps, finance while it waits), the step
  panel says where the purchase stands instead. After the order the move
  is the checker's: the page says so, with the checker's name, above the
  form that changes the checker. A closed purchase says how it was closed:
  declined, rejected or cancelled.
- **Step documents** are buttons inside the step panel, each bound to one
  kind: the budget exception in Register, quote / comparison / contract in
  Sourcing, invoice / faktur pajak in Match. The step's own "still missing"
  list sits beside them.
- **Anything else** goes through "Attach other" in the file section, with a
  kind chooser filled from the copy's `attachable`. This is finance's
  interface, so a chooser is fine here.
- **Other hats.** When `views` holds `requester`, the page links to "Your
  request". When it holds `checker` and the order is waiting, it links to
  "Record the delivery".
- **Read-only for the director**, and for the approver outside their own
  steps: no step panel, everything else the same.

The checker's page is a single column built for a phone: the order, the
vendor's name, the lines with a quantity and a condition each, "Add a
photo" (opens the camera) and "Delivery note", whether it matches, and a
note. No prices, whoever the checker is. The checker's copy of the history
carries no detail, so its lines say what happened and nothing more
("Order issued", "Attached a file").

### 9. Splitting `PurchaseDrawer.tsx`

The drawer is taken apart by moving code, not rewriting it. The step
panels keep their props and logic.

```
 src/pages/
   PurchasingPage.tsx          lists, vendors, settings, the ?open= forward
   PurchaseRequestPage.tsx     new / draft form / tracking
   PurchaseHandlingPage.tsx    finance, director, approver
   PurchaseCheckPage.tsx       the checker
 src/components/purchasing/
   RequestForm.tsx             the form itself (no Drawer)
   Tracking.tsx                Progress, RequestedItems, MilestoneHistory
   Summary.tsx, Lines.tsx, History.tsx
   PurchaseFile.tsx            the list, the viewer, AttachButton
   PageParts.tsx               the back link; loading, not found, failed
   steps/                      Register, Source, Approve, Order, Receive, Match
   LineEditor.tsx              gains the table layout
   printOrder.ts
   paths.ts                    purchasePath(view, id), pageFor(purchase)
   usePurchase.ts              load by id and view, run an action, not found
   labels.ts
 src/lib/useStash.ts           the sessionStorage stash
```

`PurchaseDrawer.tsx` is deleted. `Vendors.tsx` is untouched.

Three things outside `purchasing/` change with it:

- **One route for the request page.** `/purchasing/requests/:id`, where
  `new` is a new request. One route keeps the form mounted while the
  address changes from `/new` to the draft's own, so what the form is
  showing (a file that failed, say) survives the first save.
- **The shared prompt takes `suggestions`.** `useDialog().prompt` gains an
  optional list of ready-made answers, each filled in with one click. The
  decline and cancel prompts use it for the petty-cash reason. No other
  caller passes it.
- **`dtg-btn-ghost` gets a definition.** The class is used in 30 places
  across the app and was never defined in `index.css`, so those buttons
  had no layout of their own: an icon sat on the line above its label. The
  new pages use it for their least important actions, so it is defined
  here (inline layout, muted text, a hover). Every existing use sets its
  own padding and size, which still apply.

### 10. Notification links

- `purchases_notify`: the default link becomes `/purchasing/register/<id>`,
  or `/purchasing/check/<id>` for the kind `purchase_check_needed`. Callers
  that pass their own link (IT's `/equipment?tab=awaiting`) are unchanged,
  so no calling function is redefined for this.
- `purchases_notify_requester`: `/purchasing/requests/<id>`.
- `purchases_submit`'s text to finance loses "or close it as petty cash".

### 11. Signatures, and re-running

PostgREST can't choose between `purchases_get(uuid)` and
`purchases_get(uuid, text default null)` when only `p_id` is sent. Every
function whose arguments change has its old signature dropped in the same
migration, before the new one is created:

- `purchases_get(uuid)`
- `purchases_can(public.purchases)`
- `purchases_document_add(uuid, text, text, text, integer, text)`
- `purchases_document_delete(uuid, uuid)`
- `purchases_close_petty_cash(uuid, numeric)`

The new signatures get the same grants as the old ones: helpers revoked
from `public`, `anon` and `authenticated`; page functions granted to
`authenticated`.

The migration is one `begin; … commit;` and safe to re-run: the drops are
`if exists`, the row update matches nothing the second time, and the check
constraint is dropped and added again.

**Tests.** `assets.test.mjs` replays `20261017000100`, which re-creates the
old signatures beside the new ones. It replays this migration straight
after, and so does the "safe to re-run" step in `purchasing.test.mjs`.

## Risks / Trade-offs

- **The front end and the database land at different moments** → the
  migration goes first, because the *new* front end on the *old* database
  does not work at all (`p_view` is unknown). The *old* front end on the
  *new* database works, since the new parameters have defaults, with two
  gaps for the minutes until the merge:
  - the Petty cash button fails, with a message;
  - someone who is finance, the director or the approver can't act as the
    requester or the checker of a purchase from the old drawer. It asks for
    no view, gets the full copy, and that copy now carries only the
    handling actions.

  Both close when the new pages deploy. See the migration plan.
- **A large component is taken apart** → the step panels are moved, not
  rewritten, and the whole chain is run on live after the merge, as last
  time.
- **A full viewer sees less on their own request page than they could** →
  intended; the page links to the register, one click away.
- **Rows closed as petty cash change status for good** → their
  `petty_cash` event stays in the history, and the reason says what
  happened. There is no way back to the old status, and nothing needs one.
- **Unsaved text sits in the browser** → `sessionStorage` only, keyed by
  user, cleared on sign-out and when the tab closes. A request holds no
  prices or vendor.
- **Files chosen on a new request are lost if the requester leaves before
  saving** → the restored page names them. Storing a file needs the draft
  to exist first.
- **An approver or director named as checker lands on the handling page
  from an old link once the delivery is in** → the page links to the check
  page whenever they hold that view.

## Migration Plan

This change is archived in its own pull request, so the steps that can only
happen on live are not tasks here. They go in the pull request description:

1. CI is green on the pull request.
2. From the branch, up to date with `main`: `migration list --remote`
   (only `20261203000100` should be local-only), then push it, with
   migrations enabled in `config.toml` for the push only. The roster split
   (`roster-split-by-work-pattern`) was merged onto this branch before it
   shipped, so its migration, `20261204000100`, is local-only too and goes
   in the same push.
3. Merge. Vercel deploys the front end.
4. On live: open an old notification link; make a request with a file as a
   finance user and check it reads as a requester's; decline a small
   request; run one purchase through to payment.
5. Tell finance that "Petty cash" is gone and "Decline" replaces it.

**Rollback.** Revert the merge. The old front end runs on the new
database with the two gaps listed under Risks, so the database is left as
it is while the problem is fixed. If the revert had to last, a small
follow-up migration would give the default view its mixed `can` back.

## Open Questions

- **The vendor form.** It stays in its drawer. If it should become a page
  too, that is a small follow-up on the same pattern.
- **The ready-made decline reason.** The wording above is a first draft;
  finance may prefer their own.
