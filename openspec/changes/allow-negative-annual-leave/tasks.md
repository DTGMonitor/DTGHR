# Tasks

## 1. Migration

- [x] 1.0 Check whether `roster-edits-over-approved-leave` has landed, and follow its rule for charged days in 1.2. It is finished on its branch but not merged; the suites pass with both migrations
- [x] 1.1 New migration dated after `20261211000100` (the date reserved by `roster-edits-over-approved-leave`), in a single `begin; … commit;`, safe to re-run. Copy each redefined function from its latest definition, and check no later migration redefines it
- [x] 1.2 `leaves_annual_after(employee_id, start, end)`: balance after the request and its as-at date, per design decision 2. Nothing for founders. Revoked from `public`, `anon` and `authenticated`
- [x] 1.3 `submit_leave_request` (from `20260930000800`): remove the annual balance check. Keep the check for other types, the founder refusal and the overlap check
- [x] 1.4 `leaves_working_days` (from `20260930000800`): add `annual_after` and `annual_after_at`, null for founders
- [x] 1.5 `leaves_pending_approvals` (from `20260926000300`): add both fields to annual requests
- [x] 1.6 `leaves_request_balance(id)`: the same two fields for the panel, while the request is pending and annual. For its owner and whoever may review it. `leaves_get` is left alone (design decision 3)
- [x] 1.7 `propose_shift_changes` (from `20260926000400`): remove the annual leave cap
- [x] 1.8 `change_requests_json` (from `20260926000400`): for administrators, add each employee's balance at the period end to pending proposals that add AL days. Net off AL days the proposal gives back

## 2. Database tests

- [x] 2.1 `leaves.test.mjs`: replace "annual is checked against the year-end position" with a request beyond the balance that is accepted. Approving it leaves the balance below zero
- [x] 2.2 `schedules.test.mjs`: replace "the annual-leave cap counts approved requests…" with a proposal beyond the balance that is accepted. Keep its check that approved requests count in the balance
- [x] 2.3 The study leave refusal still passes unchanged
- [x] 2.4 Resulting balance: a plain request, a range holding a planned AL day, a request next year, one across the new year, and a founder
- [x] 2.5 The form, the queue and the panel functions give the same figure. With two pending requests, approving one lowers the other's figure
- [x] 2.6 The figure is absent from decided requests and other leave types. A non-administrator gets no balance in a proposal shared with a colleague
- [x] 2.7 `npm run test:db` passes

## 3. Leave page

- [x] 3.1 Add the new fields to `src/types/leave.ts` and `leaveService.ts`
- [x] 3.2 `LeaveRequestModal.tsx`: for annual leave, show the resulting balance with its date. Below zero, use gold and say the approver decides. Submit stays enabled
- [x] 3.3 `LeavesPage.tsx` approval queue: show the resulting balance on annual requests, gold below zero. Reload the queue after each decision
- [x] 3.4 `LeaveDetailPanel`: show the same figure while the request is pending
- [x] 3.5 Check that the balance card and the dashboard tile read well with a negative balance

## 4. Roster

- [x] 4.1 `SchedulesPage.tsx` edit bar: replace "ask a superuser" with wording that the approver decides. Use gold, and correct the comment that says the server refuses
- [x] 4.2 `ApprovalsPanel.tsx` and `src/types/schedule.ts`: show each employee's resulting balance and its date on proposals that add AL days
- [x] 4.3 `RosterGrid.tsx`: correct the comment that says only a superuser can take a balance below zero

## 5. Check and ship

- [x] 5.1 `npm run build` passes
- [x] 5.2 In the browser on a local stack: send a request below zero, approve it as a line manager, and see the negative balance on the Leave page, dashboard and roster. Do the same with a roster proposal
- [ ] 5.3 Tell HR and approvers: requests below zero now reach them, the balance is shown beside each one, and nothing recovers the days if the person leaves
- [ ] 5.4 Once `roster-edits-over-approved-leave` is merged (6bb3e2e in `origin/main`): bring `main` into this branch, rerun the tests, then "Deploy database" from the pull request's branch, dry run first, then merge
- [ ] 5.5 On live: check that a pending annual request shows its resulting balance
