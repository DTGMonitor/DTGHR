# Tasks

## 1. Migration

- [x] 1.1 Work on a branch from an up-to-date `main`, not on `feat/purchasing-pages`
- [x] 1.2 New migration `20261204000100_roster_split_by_work_pattern.sql`, in a single `begin; … commit;`, safe to re-run. It does not touch `get_schedule_detail()`, `schedules_list_employees()`, `schedules_can_see_cell()` or the read policy
- [x] 1.3 A private helper that answers "does this employee cover this schedule": active, `is_backup_engineer`, and at least one cell in the schedule whose code has `shift_codes.is_field_day`. `security definer`, not granted to `anon` or `authenticated`
- [x] 1.4 `schedules_visible_employee_ids_for(p_schedule_id)`, per design 1:
  - `null` for an administrator; empty for an account with no employee record
  - all active employees for a viewer with `is_management_role`
  - otherwise active employees of the viewer's work pattern; plus the active crew when the viewer covers this schedule; plus every employee who covers this schedule when the viewer is crew
  - the viewer's own id always
  - no finance branch
- [x] 1.5 `schedules_visible_employee_ids()`, per design 3: the same rule with the month taken out, so a crew viewer gets the active back-up engineers and a back-up engineer gets the active crew
- [x] 1.6 Keep the grants as they are: both functions revoked from `public`, `schedules_visible_employee_ids_for` granted to `authenticated`

## 2. Tests

- [x] 2.1 In `supabase/test/areas/schedules.test.mjs`, put the split back (the earlier steps are at `8f203fb^`): office-day staff see no crew, the crew see no office-day staff, each still sees their own row
- [x] 2.2 The back-up engineer sees the crew only in a month she holds a DS or NS day, by the detail and by a direct read of `shift_assignments`. Clearing the capability closes it again
- [x] 2.3 New: the crew sees the back-up engineer's whole row in that month, office days included, by the detail and by a direct read; not in a month she holds only office days; not for an office-day employee who holds a DS day without the capability
- [x] 2.4 New: an office-day viewer with `is_management_role` sees the crew and the office-day staff, no former employee, an empty leave list, and `null` for every balance but their own
- [x] 2.5 Finance (`HIMAWAN`, office-day) sees office-day staff and no crew
- [x] 2.6 Direct read: a crew account gets no office-day cells and no former employee's cells, and nobody but an administrator gets a draft's cells
- [x] 2.7 The name list, per design 3: the office viewer's holds no crew; the crew viewer's holds the back-up engineer and no other office-day employee; `U.NOBODY` gets an empty list; the administrator's is unchanged. In a month the back-up engineer does not cover, the crew viewer's detail holds none of her cells
- [x] 2.8 Fix the balance step: it reads Lintang from the office viewer's response, where he no longer appears. Compare with Nessy, who is in the same group
- [x] 2.9 Update the comment that heads the visibility steps. Run `npm run test:db` and note any expectation that changes in another suite

## 3. Front end

- [x] 3.1 `SchedulesPage`: the caption counts an office-day row as "Back-up" when the name list marks the person a back-up engineer and the row holds a field-day code this month (`is_field_day` from `useShiftCodes`), per design 6
- [x] 3.2 `SchedulesPage`: rewrite the comments that say everyone sees every colleague's roster
- [x] 3.3 `SettingsPage`: the help text of Management and of Back-up engineer, per design 7
- [x] 3.4 `npm run build` passes

## 4. Ship

- [x] 4.1 Push the branch and hand over the compare link, with a pull request description that carries the after-merge steps below
- [x] 4.2 As soon as it is merged, push the migration by hand from an up-to-date `main`: migrations enabled in `config.toml` for the push only, `migration list --remote`, `db push --remote --dry-run`, the push, then `git checkout supabase/config.toml`. Use `--include-all` if `20261203000100` is not yet live
- [ ] 4.3 On live, as an office-day account: a published month shows no Adib, Aris or Lintang. As a crew account: no office-day rows, except the back-up engineer in a month she covers. As a Management account: both groups
- [ ] 4.4 Tell staff that the roster now shows their own group only, and whom to ask if they need both
- [ ] 4.5 On archive, rewrite the Purpose line of `openspec/specs/roster-visibility/spec.md`, which still says every member of staff sees the whole roster. The archive rides with the next pull request that has real changes
