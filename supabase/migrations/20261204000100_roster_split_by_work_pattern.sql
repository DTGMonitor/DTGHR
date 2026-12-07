-- ===========================================================================
-- The roster, split by work pattern.
--
-- Management, December 2026: shift workers have no need to see the regular
-- day workers' roster, and the day workers no need to see the shift workers'.
-- It is a rule, so the other group's rows are not returned at all. This
-- closes what 20261013000100 opened, and it is not the rule from before
-- then: finance loses its exception, the crew now sees a back-up engineer
-- who is covering their roster, and the Management capability sees both
-- groups.
--
-- You see a row in a month when you share a group with it that month. The
-- groups are the crew (work_pattern 'roster') and the office ('office_day').
-- A back-up engineer who covers the roster in a month -- active, the flag,
-- and a field-day cell (DS, NS) in that schedule -- is in both for that
-- month.
--
--   * schedules_covers_roster(employee, schedule): that test, asked once of
--     the viewer and once of each back-up engineer, so the two directions
--     cannot drift apart.
--   * schedules_visible_employee_ids_for(schedule): the rule for one month.
--     The read policy on shift_assignments and get_schedule_detail() call it.
--   * schedules_visible_employee_ids(): the same rule with the month taken
--     out, for the grid's name list (schedules_list_employees), which is
--     loaded once. A crew member gets the back-up engineers' names in every
--     month and a back-up engineer the crew's: names only, and the grid
--     draws a row only where the month has cells.
--
-- Administrators see everyone (null), former staff too. The Management
-- capability (employees.is_management_role) sees every active employee and
-- nothing else new: get_schedule_detail() is not touched, so the leave list
-- and colleagues' balances stay an administrator's. An account with no
-- employee record sees nothing. The viewer's own row is always theirs.
--
-- Nothing prices payroll, counts leave or draws the dashboard through the
-- viewer's access to the roster -- those functions run as their owner -- so
-- taking finance's exception away changes no payslip.
--
-- Safe to re-run. create or replace keeps the grants the two visibility
-- functions already have.
-- ===========================================================================

begin;

-- Whether this employee covers the roster in this schedule: a back-up
-- engineer, still on staff, holding at least one shift in it. The flag alone
-- is not enough (a month with no shift is an office month), and neither is a
-- shift alone (a DS typed on the wrong row opens nothing).
create or replace function public.schedules_covers_roster(p_employee_id uuid, p_schedule_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    select exists (
        select 1
          from public.employees e
          join public.shift_assignments a on a.employee_id = e.id
         where e.id = p_employee_id
           and e.is_active
           and e.is_backup_engineer
           and a.schedule_id = p_schedule_id
           and a.shift_code in (select code from public.shift_codes where is_field_day));
$$;

-- Internal: the visibility functions call it as their owner.
revoke all on function public.schedules_covers_roster(uuid, uuid) from public, anon, authenticated;

-- Employee ids whose rows of one schedule the caller may see. NULL means
-- unrestricted (an administrator); an empty array means nothing at all.
create or replace function public.schedules_visible_employee_ids_for(p_schedule_id uuid)
returns uuid[]
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
    v_viewer public.employees%rowtype;
    v_covering boolean;
    v_ids uuid[];
begin
    if public.is_admin() then
        return null;
    end if;

    select * into v_viewer from public.employees where user_id = auth.uid() limit 1;
    if not found then
        return '{}'::uuid[];
    end if;

    if v_viewer.is_management_role then
        -- Both groups. Former staff stay an administrator's concern.
        select coalesce(array_agg(e.id), '{}'::uuid[]) into v_ids
          from public.employees e
         where e.is_active;
    else
        -- Covering the roster this month means needing to read it.
        v_covering := public.schedules_covers_roster(v_viewer.id, p_schedule_id);

        select coalesce(array_agg(e.id), '{}'::uuid[]) into v_ids
          from public.employees e
         where e.is_active
           and (e.work_pattern = v_viewer.work_pattern
                or (v_covering and e.work_pattern = 'roster')
                -- And the crew sees who is covering with them.
                or (v_viewer.work_pattern = 'roster'
                    and e.is_backup_engineer
                    and public.schedules_covers_roster(e.id, p_schedule_id)));
    end if;

    -- A deactivated employee still sees their own row if they keep a login.
    if not (v_viewer.id = any(v_ids)) then
        v_ids := v_ids || v_viewer.id;
    end if;
    return v_ids;
end;
$$;

-- The same rule with the month taken out: whose names the grid may be given.
-- Every id the function above can return is also returned here.
create or replace function public.schedules_visible_employee_ids()
returns uuid[]
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
    v_viewer public.employees%rowtype;
    v_ids uuid[];
begin
    if public.is_admin() then
        return null;
    end if;

    select * into v_viewer from public.employees where user_id = auth.uid() limit 1;
    if not found then
        return '{}'::uuid[];
    end if;

    select coalesce(array_agg(e.id), '{}'::uuid[]) into v_ids
      from public.employees e
     where e.is_active
       and (v_viewer.is_management_role
            or e.work_pattern = v_viewer.work_pattern
            or (v_viewer.is_backup_engineer and e.work_pattern = 'roster')
            or (v_viewer.work_pattern = 'roster' and e.is_backup_engineer));

    if not (v_viewer.id = any(v_ids)) then
        v_ids := v_ids || v_viewer.id;
    end if;
    return v_ids;
end;
$$;

commit;
