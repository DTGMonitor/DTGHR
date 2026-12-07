# Tasks

Groups 1–4 are the database side and its tests. Groups 5–8 are the front
end. Group 9 gets the pull request ready. The steps that happen on live
(pushing the migration, checking it there, telling finance) are in the
design's migration plan and go in the pull request description, because
this change is archived before it merges.

## 1. Migration: the view

- [x] 1.1 New migration `20261203000100_purchasing_pages.sql`, in a single `begin; … commit;`, safe to re-run. First confirm that no migration after `20261017000100` defines a `purchases_*` function, so each redefinition below starts from that file
- [x] 1.2 `purchases_views(r)` and `purchases_view(r, p_view)`, as in design 2. `purchases_shape(r)` stays as it is: it is the default when no view is asked for
- [x] 1.3 `purchases_can(r, p_view)` in place of `purchases_can(r)` (drop the old signature):
  - `requester`: the requester's actions by status, as now;
  - `full`: finance's and the approver's actions, as now, with `decline` at `submitted` and no `close_petty_cash`;
  - `checker`: `receive` and `add_document` while `ordered`
- [x] 1.4 `purchases_doc_kinds(r, p_view)`:
  - `requester`: `request`, `approval_evidence` while `draft` or `submitted`;
  - `full`: all 11 for finance while neither a draft, `paid` nor `cancelled`;
  - `checker`: `delivery_photo`, `delivery_note` while `ordered`.

  `purchases_doc_kinds(r)` becomes the union over the caller's views, for the storage insert policy
- [x] 1.5 `purchases_serialise`: `can` and the new `attachable` for the shape being served, and the new `views`
- [x] 1.6 Reads:
  - `purchases_get(p_id, p_view default null)` in place of `purchases_get(p_id)` (drop the old signature); `PT404` when the caller doesn't hold the view;
  - `purchases_mine()` always serialises as `requester`;
  - `purchases_to_check()` always serialises as `checker`
- [x] 1.7 `purchases_create`, `purchases_update` and `purchases_submit` return the requester's copy. `purchases_submit`'s text to finance reads "Register it, return it, or decline it."
- [x] 1.8 `purchases_receive` returns the checker's copy from both of its returns. Copy the function whole from `20261017000100` and change nothing else

## 2. Migration: petty cash out, decline in

- [x] 2.1 `purchases_decline(p_id, p_reason)`, as in design 7:
  - finance only, `submitted` only, reason required;
  - sets `cancelled`, `cancel_reason`, `cancelled_at`;
  - writes a `declined` event;
  - settles `purchase_submitted`;
  - sends the requester `purchase_closed` ("Declined: …") with the reason;
  - returns the full copy
- [x] 2.2 `purchases_cancel`: finance cancels from `sourcing` to `ordered` only. The requester's own cancel returns the requester's copy, finance's the full copy
- [x] 2.3 `purchases_milestone`: the outcome `declined` for a cancelled purchase with a `declined` or an old `petty_cash` event; the `petty_cash` status branch goes
- [x] 2.4 Drop `purchases_close_petty_cash(uuid, numeric)`
- [x] 2.5 Rows in `petty_cash` become `cancelled` with the reason "Closed as petty cash" and `cancelled_at` from `updated_at`; their events stay. Then replace `ck_purchases_status` without `petty_cash`

## 3. Migration: documents, notifications, grants

- [x] 3.1 `purchases_document_add(…, p_view default null)` and `purchases_document_delete(…, p_view default null)` (drop the old signatures): the kind is checked against the view's kinds, and the copy returned is the view's
- [x] 3.2 `purchases_document_get` and `purchases_storage_can_read` allow a file when any view the caller holds shows it
- [x] 3.3 Links:
  - `purchases_notify` defaults to `/purchasing/register/<id>`, or `/purchasing/check/<id>` for `purchase_check_needed`; a link passed by the caller is kept;
  - `purchases_notify_requester` links to `/purchasing/requests/<id>`
- [x] 3.4 Grants for every new or changed signature: helpers revoked from `public`, `anon` and `authenticated`; `purchases_get`, `purchases_decline` and the two document functions granted to `authenticated`

## 4. Tests

- [x] 4.1 `assets.test.mjs` replays this migration straight after `20261017000100`. The "safe to re-run" step in `purchasing.test.mjs` replays both, in order
- [x] 4.2 Views:
  - a finance user's own request comes back from `purchases_mine()` and from `purchases_get(id, 'requester')` as a requester's copy: no lines, vendor, amounts or checker;
  - the same purchase with `'full'` is the full copy;
  - `views` lists both;
  - a view the caller doesn't hold is `PT404`;
  - an approver named as checker gets no prices from `purchases_to_check()`
- [x] 4.3 Actions per view: the requester's copy carries only the requester's actions, the full copy only finance's and the approver's, the checker's only `receive` and `add_document`
- [x] 4.4 Documents per view:
  - a finance user attaches `request` to their own draft as a requester;
  - `quote` on their own draft is refused;
  - `attachable` matches what the server accepts in each view;
  - a requester can no longer attach `other`
- [x] 4.5 Decline, replacing the petty-cash step:
  - a reason is required;
  - only finance, only at `submitted`;
  - the status is `cancelled`, the event `declined`, the requester's outcome `declined` with the reason;
  - finance's `purchase_submitted` is settled and the requester gets `purchase_closed`;
  - finance's cancel at `submitted` is now refused
- [x] 4.6 A row put into `petty_cash` (with the check dropped for the test) is `cancelled` with "Closed as petty cash" after the migration is replayed, keeps its `petty_cash` event, and reads as `declined` to its requester
- [x] 4.7 Notification links: `/purchasing/register/<id>` for finance and the approver, `/purchasing/requests/<id>` for the requester, `/purchasing/check/<id>` for the checker, `/equipment?tab=awaiting` for IT
- [x] 4.8 Bring the existing steps in line (the `get` helper where a step relies on a full viewer's own request, the cancel windows, "who sees what", the milestone outcomes). `npm run test:db` passes in full

## 5. Front end: service, routes, shared pieces

- [x] 5.1 `purchaseService.ts`:
  - `get(id, view?)`, and a `view` on `upload` and `removeDocument`;
  - `decline(id, reason)`; `closePettyCash` goes;
  - types: no `petty_cash` status or outcome, no `close_petty_cash`; add `decline`, the outcome `declined`, `views` and `attachable`
- [x] 5.2 `routes/purchases.ts`: `view` passed through on the read and the document routes; `POST /purchases/:id/decline`; the `/petty-cash` route goes
- [x] 5.3 `labels.ts`: no `petty_cash` chip; the outcome "Declined"; the event label "Declined"; the old "Closed as petty cash" event label stays for old histories
- [x] 5.4 `paths.ts` (`purchasePath(view, id)` and `pageFor(purchase)`, as in design 6) and `usePurchase.ts` (load by id and view, run an action, not found)
- [x] 5.5 Move the pieces out of `PurchaseDrawer.tsx` without rewriting them: `Tracking.tsx`, `Summary.tsx`, `Lines.tsx`, `History.tsx`, `PurchaseFile.tsx`, `steps/*` and `printOrder.ts`, as in design 9. The client's `attachable()` goes; the file list reads the copy's `attachable`
- [x] 5.6 `src/lib/useStash.ts`: text kept in `sessionStorage` under the user and a key, every read and write wrapped so the form works without storage; cleared on sign-out

## 6. Front end: the request page

- [x] 6.1 `PurchaseRequestPage` and its route in `App.tsx`: `/purchasing/requests/:id`, where `new` is a new request
- [x] 6.2 `RequestForm` as the page's form, no drawer, as in design 4:
  - "Submit to finance", "Save draft" and "Discard" (or "Delete draft" once it exists);
  - the line that anything up to the petty-cash limit needs no request;
  - a new request's address becomes `/purchasing/requests/<id>` once the draft exists
- [x] 6.3 Attachments on the form:
  - "Attach a file" (`request`) and, in the urgent section, "Attach the screenshot" (`approval_evidence`); no kind list;
  - files chosen before the draft exists wait and are listed as such; on a draft they go up at once;
  - Submit runs save, upload, submit in order and stops at the first failure, naming a file that failed
- [x] 6.4 The stash: restore on return with a line saying so, name the files to choose again, and "Discard"; cleared on save, submit and discard
- [x] 6.5 After submit, the tracking view on the same page: progress, outcome, items, own attachments, milestone history, "Attach a file" and "Cancel request" while `submitted`. A returned draft shows finance's note above the form. "Open in the register" when `views` holds `full`

## 7. Front end: the handling and check pages

- [x] 7.1 `PurchaseHandlingPage` and its route `/purchasing/register/:id`: two columns from `xl` (the request, summary, file and history; the step), stacked below it as the request, the step, then the rest, as in design 8. No step panel for the director
- [x] 7.2 Step documents as named buttons: the written exception in Register, quote / comparison / contract in Sourcing, invoice / faktur pajak in Match. "Attach other" in the file section, with a kind chooser filled from `attachable`
- [x] 7.3 `LineEditor`: a table when its own box is at least 41rem wide, today's stacked cards when it is narrower
- [x] 7.4 Register step: "Decline" with a required reason and the ready-made petty-cash reason, in place of "Petty cash". The note when the amount is at or below the petty-cash limit, while `submitted` or `sourcing`
- [x] 7.5 Links to the caller's other pages: "Your request" when `views` holds `requester`, "Record the delivery" when it holds `checker` and the order is waiting
- [x] 7.6 `PurchaseCheckPage` and its route `/purchasing/check/:id`: one column for a phone, with the goods received form, "Add a photo" (camera) and "Delivery note", and no prices

## 8. Front end: lists and links

- [x] 8.1 `PurchasingPage`: rows link to the page for their tab; "New request" links to `/purchasing/requests/new`; the drawer and form state go; the intro and the closed-status list lose petty cash
- [x] 8.2 `?open=<id>` forwards with `pageFor`, replacing the address; "could not be found" over the lists when it can't
- [x] 8.3 The purchase links on the finance request page and in the asset drawer point at `/purchasing/register/<id>`
- [x] 8.4 Delete `PurchaseDrawer.tsx`. Nothing under `components/purchasing` imports `Drawer` except `Vendors.tsx`. `npm run build` and `npx tsc -b --noEmit` pass

## 9. The pull request

- [x] 9.1 Against the local stack with this migration applied, check every page at phone and desktop width: a new request with a file, an urgent one with a screenshot, leaving and coming back, a returned request, the tracking view, each handling step, the check page, and an old `?open=` link
- [x] 9.2 Write the pull request description, with the after-merge checklist from the design's migration plan
