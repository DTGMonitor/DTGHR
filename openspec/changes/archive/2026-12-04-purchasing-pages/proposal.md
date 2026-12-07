# Purchasing on pages

## Why

Purchasing has been live since late November, and three things came back
from using it:

1. **The drawer makes the request hard to fill in.** The request form and
   every purchase view open in a side panel 576 px wide. A click outside it,
   or Escape, closes it and throws away what was typed. A file can only be
   attached after saving the draft and opening it again.
2. **Petty cash doesn't belong in this flow.** Finance's register step has a
   "Petty cash" button that closes a request as petty cash. Petty cash is
   for things up to Rp 500,000, which this flow is not for, so the button
   makes this flow look like the way to ask for petty cash.
3. **Requesting isn't the same for everyone.** The screen is chosen by the
   person's role. Someone from finance who opens their own request gets
   finance's handling screen, and its attach list offers 11 document types,
   8 of which the server refuses on their own draft. The rule is that
   everyone requests the same way, whatever their role. Finance has its own
   interface for *handling* requests, not for making them.

## What Changes

- **Pages replace the drawer.** Every purchase view gets its own page and
  address. The lists stay where they are, on `/purchasing`.

  | Address | Page | For |
  |---|---|---|
  | `/purchasing/requests/new` | New request | everyone |
  | `/purchasing/requests/<id>` | The form while it is a draft, then the progress view | the requester |
  | `/purchasing/register/<id>` | Handling: the request, the lines, the file, the step to take | finance, the director, the approver |
  | `/purchasing/check/<id>` | Goods received | the named checker |

- **One request form, on one page.** It has "Save draft" and "Submit to
  finance"; Submit saves, stores the attachments and submits in one go.
  Files are attached on the form itself, with no type list. The urgent
  section has its own button for the approval screenshot. What was typed is
  kept if the requester leaves the page and comes back.
- **The page decides what you see, not your role.** My requests and the
  request page show the requester's view to everyone, finance, the director
  and the approver included. The register and the handling page are where
  finance works. Someone who has both (a finance user who raised a request)
  gets a link from one to the other. The same goes for the checker's page:
  it shows no prices, whoever the checker is.
- **Finance's handling page asks for each step's documents by name.** "Add
  a quote" while sourcing, "Invoice" and "Faktur pajak" at the match, and so
  on. The purchase lines are edited in a table instead of stacked cards. The
  page offers only document kinds the server will accept.
- **Petty cash leaves the flow. BREAKING.** The "Petty cash" button, the
  `petty_cash` status, the "Petty cash" outcome on the progress bar and its
  notification all go.
  - In their place finance can **decline** a submitted request with a
    reason, for example "under the petty-cash limit: buy it from petty
    cash". A declined request is final, and the requester is told why.
  - Purchases already closed as petty cash become declined ones, with the
    reason "Closed as petty cash". Their history is kept.
  - The request form says up front that anything up to the limit is bought
    from petty cash and needs no request.
  - When a purchase turns out to be at or below the limit, the handling page
    points it out to finance. Nothing is refused: an urgent or related-party
    purchase goes through this flow at any value, and a small order can
    still matter for a vendor's month total.
  - The Rp 500,000 limit setting stays, as the floor of this flow.
- **Notifications open the right page.** The requester's open the request
  page, finance's and the approver's the handling page, the checker's the
  check page. Links already sent (`/purchasing?open=<id>`, in the inbox and
  in emails) keep working: they forward to the right page.

### Non-goals

- The vendor list. It keeps its drawers; say so if the vendor form should
  move to a page too.
- The petty cash book (Route 1). Still the next change.
- The purchasing rules themselves: routing by value, evidence per tier,
  approval, the checker rule, the goods received note, the match and the
  payment all stay as they are.
- A different router. Blocking navigation away from an unsaved form would
  need the app's router replaced; keeping the typed text does the job
  without it.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `purchasing`:
  - new: purchases open on pages; the request is filled in on one page; the
    handling page asks for each step's documents;
  - "Finance registers the request": decline replaces closing as petty cash;
  - "One file per purchase": what can be attached follows the page, and the
    requester is not asked for a document kind;
  - "Who sees what": the view follows the page, not the role;
  - "The requester tracks progress by milestone": "Declined" replaces
    "Petty cash" as an outcome;
  - "Append-only purchase history": "declined" replaces "closed as petty
    cash" in the list of events.
- `notifications`: "Purchases notify the people who act next" links each
  recipient to their own page, and a declined request replaces a petty-cash
  closure.

## Impact

- **Database:** one new migration, `20261203000100_purchasing_pages.sql`.
  No new tables or columns.
  - A view parameter on the reads and on the functions two kinds of people
    share (`purchases_get`, the document functions), with the old role-first
    choice as the default.
  - `purchases_can` and `purchases_doc_kinds` answer for one view.
  - New `purchases_decline`. `purchases_close_petty_cash` is dropped.
  - Rows in `petty_cash` become `cancelled`, and the status check loses
    `petty_cash`.
  - Notification links point at the new pages.
  - The migration goes to live just before the merge. For those few
    minutes the old front end keeps working against the new database, with
    two gaps: the Petty cash button fails, and someone from finance, the
    director or the approver can't act as requester or checker from the old
    drawer.
- **Front end:**
  - three new pages and their routes in `App.tsx`;
  - `PurchaseDrawer.tsx` (1,228 lines) is split into the pieces the pages
    share, and removed; `RequestForm.tsx` becomes the page's form;
  - `PurchasingPage.tsx` keeps the lists, links rows to pages and forwards
    old `?open=` addresses;
  - `purchaseService.ts`, `routes/purchases.ts` and `labels.ts` lose petty
    cash and gain the view and decline;
  - the purchase links on the finance request page and the asset drawer
    point at the handling page.
- **Tests:** `purchasing.test.mjs` gains steps for the views, the decline
  and the converted rows, and loses the petty-cash step. `assets.test.mjs`
  replays the new migration after the purchasing one, so the suites after it
  see the current functions.
- **People:** finance is told that "Petty cash" is gone and "Decline" is
  what to use for a request that doesn't belong here.
- **Housekeeping:** this branch carries the archive of `add-purchasing-flow`
  (it was never merged), and this change is archived in its own pull
  request, so no deployment is spent on a spec-only merge.
