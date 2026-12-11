-- ===========================================================================
-- Roster edits over approved leave.
--
-- An administrator could change a cell covered by approved leave without being
-- told. The roster changed, the request did not, and the annual balance charged
-- both: an annual day moved from the 7th to the 8th cost two days.
--
--   * leaves_charged_days(): the dates charged to annual leave, in one place.
--     For a request that is on the roster the cell decides -- AL is charged,
--     anything else is not -- and the request counts only where there is no
--     cell. Requests from before approvals wrote to the roster count as before.
--   * schedules_edit_effect(): what an edit would do to approved leave and to
--     the balance, for the screen to ask before saving. Keeps nothing.
--   * leave_day_changes: the days changed on the roster after approval, shown
--     on the request (leaves_get) and notified to the employee.
--   * Approving sick or other leave over an AL cell replaces it, so the day
--     stops costing annual leave. Cancelling puts AL back.
--   * schedules_fill_office_days() writes approved leave instead of D, as the
--     generator does, and the months it already filled over leave are repaired.
--
-- Otherwise the functions are as in 20260926000400_schedules.sql,
-- 20261009000100_notifications_phase_3.sql, 20261011000100_leave_writes_roster.sql,
-- 20261012000100_shift_code_rules.sql and
-- 20261016000300_roster_hide_and_office_days.sql.
--
-- Safe to re-run.
-- ===========================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. Which days are charged to annual leave.
-- ---------------------------------------------------------------------------

create or replace function public.leaves_charged_days(p_employee_ids uuid[], p_through date)
returns table (employee_id uuid, day date)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    select a.employee_id, a.date
      from public.shift_assignments a
     where a.employee_id = any(p_employee_ids)
       and a.shift_code = 'AL'
       and a.date <= p_through
    union
    select lr.employee_id, d::date
      from public.leave_requests lr
     cross join lateral generate_series(lr.start_date, least(lr.end_date, p_through), interval '1 day') d
     where lr.employee_id = any(p_employee_ids)
       and lr.leave_type = 'annual'
       and lr.status = 'approved'
       and lr.start_date <= p_through
       and public.leaves_is_leave_day(lr.employee_id, d::date)
       -- On the roster, a cell speaks for the day: AL is counted above.
       and not (lr.on_roster and exists (
               select 1 from public.shift_assignments a
                where a.employee_id = lr.employee_id and a.date = d::date));
$$;

create or replace function public.leaves_annual_position(
    p_employee_id uuid,
    p_through date,
    p_period_start date default null
)
returns table (
    entitlement numeric,
    taken int,
    taken_in_period int,
    remaining numeric
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    with emp as (
        select coalesce(e.annual_leave_opening_balance, 0)::numeric
               + case when e.date_of_joining is null then 0
                      else public.accrued_annual_leave(e.date_of_joining, p_through) end as ent
          from public.employees e
         where e.id = p_employee_id
    ),
    days as (
        select c.day as d
          from public.leaves_charged_days(array[p_employee_id], p_through) c
    ),
    counted as (
        select count(*)::int as n,
               count(*) filter (where p_period_start is null
                                   or d between p_period_start and p_through)::int as n_period
          from days
    )
    select coalesce((select ent from emp), 0),
           counted.n,
           counted.n_period,
           round(coalesce((select ent from emp), 0) - counted.n, 4)
      from counted;
$$;

create or replace function public.schedules_leave_and_loading(
    p_employee_ids uuid[],
    p_start date,
    p_end date
)
returns table (
    employee_id uuid,
    balance numeric,
    taken_in_period int,
    ph_loading int,
    ph_loading_ytd int,
    ph_dates date[]
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    with emp as (
        select e.id, e.date_of_joining,
               coalesce(e.annual_leave_opening_balance, 0)::numeric as opening
          from public.employees e
         where e.id = any(p_employee_ids)
    ),
    al_dates as (
        select c.employee_id, c.day
          from public.leaves_charged_days(p_employee_ids, p_end) c
    ),
    al as (
        select d.employee_id,
               count(*)::int as taken_to_date,
               count(*) filter (where d.day between p_start and p_end)::int as taken_in_period
          from al_dates d
         group by d.employee_id
    ),
    loading as (
        select a.employee_id,
               count(*) filter (where a.date >= p_start)::int as n,
               count(*)::int as ytd,
               array_agg(a.date order by a.date) filter (where a.date >= p_start) as dates
          from public.shift_assignments a
          join public.public_holidays h on h.date = a.date and h.is_national
         where a.employee_id = any(p_employee_ids)
           and a.date between make_date(extract(year from p_end)::int, 1, 1) and p_end
           and a.shift_code in (select code from public.shift_codes where is_working)
         group by a.employee_id
    )
    select emp.id,
           round(emp.opening
                 + public.accrued_annual_leave(emp.date_of_joining, p_end)
                 - coalesce(al.taken_to_date, 0), 4),
           coalesce(al.taken_in_period, 0),
           coalesce(loading.n, 0),
           coalesce(loading.ytd, 0),
           coalesce(loading.dates, '{}'::date[])
      from emp
      left join al on al.employee_id = emp.id
      left join loading on loading.employee_id = emp.id;
$$;

-- ---------------------------------------------------------------------------
-- 2. Leave that is not annual also replaces AL.
-- ---------------------------------------------------------------------------

create or replace function public.leaves_apply_to_roster(p_request_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
    v_request public.leave_requests%rowtype;
    v_code text;
    v_day date;
    v_previous text;
begin
    select * into v_request from public.leave_requests where id = p_request_id;
    if not found or v_request.status <> 'approved' or not v_request.on_roster then
        return;
    end if;
    v_code := public.leaves_roster_code(v_request.leave_type);

    for v_day in
        select g::date from generate_series(v_request.start_date, v_request.end_date, interval '1 day') g
    loop
        continue when not public.leaves_is_leave_day(v_request.employee_id, v_day);

        select a.shift_code into v_previous
          from public.shift_assignments a
          join public.work_schedules s on s.id = a.schedule_id
         where a.employee_id = v_request.employee_id
           and a.date = v_day
           and (a.shift_code in (select code from public.shift_codes where is_working)
                or (a.shift_code = 'AL' and v_code <> 'AL'))
         order by (s.status = 'published') desc, a.updated_at desc
         limit 1;
        continue when v_previous is null;

        insert into public.leave_roster_cells (leave_request_id, employee_id, date, leave_code, previous_code)
        values (p_request_id, v_request.employee_id, v_day, v_code, v_previous)
        on conflict (leave_request_id, date) do nothing;

        update public.shift_assignments
           set shift_code = v_code, updated_at = now()
         where employee_id = v_request.employee_id
           and date = v_day
           and (shift_code in (select code from public.shift_codes where is_working)
                or (shift_code = 'AL' and v_code <> 'AL'));
    end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. The days changed on the roster after approval.
-- ---------------------------------------------------------------------------

create table if not exists public.leave_day_changes (
    leave_request_id uuid not null references public.leave_requests (id) on delete cascade,
    employee_id      uuid not null,
    date             date not null,
    from_code        text not null references public.shift_codes (code),
    -- Null when the cell was cleared.
    to_code          text references public.shift_codes (code),
    changed_by       uuid,
    -- Stored: the employee cannot read other people's profiles.
    changed_by_name  text,
    changed_at       timestamptz not null default now(),
    primary key (leave_request_id, date)
);

create index if not exists ix_leave_day_changes_employee_date
    on public.leave_day_changes (employee_id, date);

alter table public.leave_day_changes enable row level security;
revoke all on public.leave_day_changes from anon, authenticated;

-- The approved leave a change would take this day off: the cell holds the
-- leave's code, or is empty on a leave day, and the new code is another one.
create or replace function public.leaves_day_taken_off(
    p_employee_id uuid,
    p_day date,
    p_from_code text,
    p_to_code text
)
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    select lr.id
      from public.leave_requests lr
     cross join lateral (select public.leaves_roster_code(lr.leave_type) as code) l
     where lr.employee_id = p_employee_id
       and lr.status = 'approved'
       and p_day between lr.start_date and lr.end_date
       and p_from_code is distinct from p_to_code
       and p_to_code is distinct from l.code
       and (p_from_code = l.code
            or (p_from_code is null and public.leaves_is_leave_day(p_employee_id, p_day)))
     order by lr.reviewed_at desc nulls last
     limit 1;
$$;

-- Write one cell for a person's edit, keeping the request's record of changed
-- days. Returns the assignment, the code before, and the leave day it took.
create or replace function public.schedules_change_cell(
    p_schedule_id uuid,
    p_employee_id uuid,
    p_date date,
    p_code text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
    v_from text;
    v_taken uuid;
    v_id uuid;
    v_days jsonb := '[]'::jsonb;
begin
    select a.shift_code into v_from
      from public.shift_assignments a
     where a.schedule_id = p_schedule_id and a.employee_id = p_employee_id and a.date = p_date;

    select t.id into v_taken
      from public.leaves_day_taken_off(p_employee_id, p_date, v_from, p_code) as t(id)
      join public.leave_requests lr on lr.id = t.id and lr.on_roster;

    v_id := public.write_schedule_cell(p_schedule_id, p_employee_id, p_date, p_code);

    if v_taken is not null then
        insert into public.leave_day_changes
            (leave_request_id, employee_id, date, from_code, to_code, changed_by, changed_by_name)
        select lr.id, p_employee_id, p_date, public.leaves_roster_code(lr.leave_type), p_code,
               auth.uid(), public.notifications_actor_name()
          from public.leave_requests lr where lr.id = v_taken
        on conflict (leave_request_id, date)
            do update set to_code = excluded.to_code, changed_by = excluded.changed_by,
                          changed_by_name = excluded.changed_by_name, changed_at = now();
        v_days := jsonb_build_array(jsonb_build_object(
            'leave_request_id', v_taken, 'date', p_date, 'from_code', v_from, 'to_code', p_code));
    elsif v_from is distinct from p_code then
        -- A day changed before: back to the leave's code, or to another one.
        delete from public.leave_day_changes c
         where c.employee_id = p_employee_id and c.date = p_date and c.from_code = p_code;
        update public.leave_day_changes c
           set to_code = p_code, changed_by = auth.uid(),
               changed_by_name = public.notifications_actor_name(), changed_at = now()
         where c.employee_id = p_employee_id and c.date = p_date;
    end if;

    return jsonb_build_object('assignment_id', v_id, 'from_code', v_from, 'leave_days', v_days);
end;
$$;

-- One notification per leave request, to the person whose leave it is.
create or replace function public.notifications_leave_days_changed(p_days jsonb, p_proposed_by uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
    r record;
    v_type text;
begin
    for r in
        select lr.id, lr.leave_type, e.user_id,
               count(*)::int as n,
               array_agg(x.pair order by x.day, x.ord) as details
          from jsonb_array_elements(coalesce(p_days, '[]'::jsonb)) d
          join public.leave_requests lr on lr.id = (d->>'leave_request_id')::uuid
          join public.employees e on e.id = lr.employee_id
         cross join lateral (
               values ((d->>'date')::date, 1, to_char((d->>'date')::date, 'FMDy FMDD FMMon')),
                      ((d->>'date')::date, 2, coalesce(d->>'from_code', '–') || ' → ' || coalesce(d->>'to_code', '–'))
         ) x(day, ord, pair)
         where e.user_id is not null
           -- Their own proposal: the decision already tells them.
           and e.user_id is distinct from p_proposed_by
         group by lr.id, lr.leave_type, e.user_id
    loop
        begin
            v_type := lower(coalesce((select x.label from public.leaves_rules() x where x.value = r.leave_type),
                                     r.leave_type));
            perform public.notifications_enqueue(
                array[r.user_id],
                array_remove(array[auth.uid()], null),
                'leave_day_changed',
                'Your approved leave was changed on the roster',
                public.notifications_payload(
                    'reminder', 'Leave changed',
                    'Your ' || v_type || ' was changed on the roster',
                    coalesce(public.notifications_actor_name(), 'An administrator')
                        || case when r.n = 2 then ' changed this day of your approved leave.'
                                else ' changed these days of your approved leave.' end,
                    r.details,
                    null, null,
                    '/leaves', 'Open your leave'),
                'leave_requests', r.id);
        exception when others then
            raise warning 'notifications_leave_days_changed: %', sqlerrm;
        end;
    end loop;
exception when others then
    raise warning 'notifications_leave_days_changed: %', sqlerrm;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. POST /schedules/{id}/edit-effect -- what an edit would do, before saving.
--
-- p_items: [{employee_id, date, shift_code}], shift_code null to clear. The
-- edit is made, read and taken back inside one block, so the balance it
-- reports is the balance the edit gives: there is no second copy of the rule.
-- ---------------------------------------------------------------------------

create or replace function public.schedules_edit_effect(p_schedule_id uuid, p_items jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
    v_schedule public.work_schedules%rowtype;
    v_ids uuid[];
    v_before jsonb;
    v_after jsonb;
    v_charged jsonb;
    v_days jsonb := '[]'::jsonb;
    v_unrequested jsonb := '[]'::jsonb;
    v_bad text;
    i record;
    v_from text;
    v_leave uuid;
begin
    if not public.is_admin() then
        raise exception 'Admin only' using errcode = 'PT403';
    end if;
    select * into v_schedule from public.work_schedules where id = p_schedule_id;
    if not found then
        raise exception 'Schedule not found' using errcode = 'PT404';
    end if;
    select string_agg(distinct x->>'shift_code', ', ') into v_bad
      from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) x
     where nullif(x->>'shift_code', '') is not null
       and not coalesce(public.schedules_valid_code(x->>'shift_code'), false);
    if v_bad is not null then
        raise exception 'shift_code: not a shift code: %', v_bad using errcode = 'PT422';
    end if;
    if exists (select 1 from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) x
                where (x->>'date')::date not between v_schedule.start_date and v_schedule.end_date) then
        raise exception 'Date falls outside this schedule period' using errcode = 'P0001';
    end if;

    select coalesce(array_agg(distinct (x->>'employee_id')::uuid), '{}'::uuid[]) into v_ids
      from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) x;

    select coalesce(jsonb_object_agg(l.employee_id, l.balance), '{}'::jsonb) into v_before
      from public.schedules_leave_and_loading(v_ids, v_schedule.start_date, v_schedule.end_date) l;

    for i in
        select (x->>'employee_id')::uuid as employee_id, (x->>'date')::date as day,
               nullif(x->>'shift_code', '') as code
          from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) x
    loop
        v_from := (select a.shift_code from public.shift_assignments a
                    where a.schedule_id = p_schedule_id and a.employee_id = i.employee_id and a.date = i.day);
        v_leave := public.leaves_day_taken_off(i.employee_id, i.day, v_from, i.code);
        if v_leave is not null then
            v_days := v_days || jsonb_build_array(jsonb_build_object(
                'employee_id', i.employee_id, 'leave_request_id', v_leave,
                'date', i.day, 'from_code', v_from, 'to_code', i.code));
        end if;
        if i.code = 'AL' and v_from is distinct from 'AL' and not exists (
            select 1 from public.leave_requests lr
             where lr.employee_id = i.employee_id and lr.leave_type = 'annual'
               and lr.status = 'approved' and i.day between lr.start_date and lr.end_date
        ) then
            v_unrequested := v_unrequested || jsonb_build_array(jsonb_build_object(
                'employee_id', i.employee_id, 'date', i.day));
        end if;
    end loop;

    begin
        for i in
            select (x->>'employee_id')::uuid as employee_id, (x->>'date')::date as day,
                   nullif(x->>'shift_code', '') as code
              from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) x
        loop
            perform public.write_schedule_cell(p_schedule_id, i.employee_id, i.day, i.code);
        end loop;
        select coalesce(jsonb_object_agg(l.employee_id, l.balance), '{}'::jsonb) into v_after
          from public.schedules_leave_and_loading(v_ids, v_schedule.start_date, v_schedule.end_date) l;
        select coalesce(jsonb_agg(jsonb_build_object('employee_id', c.employee_id, 'date', c.day)), '[]'::jsonb)
          into v_charged
          from public.leaves_charged_days(v_ids, v_schedule.end_date) c
         where c.day >= v_schedule.start_date;
        raise exception 'taken back' using errcode = 'EDTRY';
    exception when sqlstate 'EDTRY' then
        null;  -- The writes are gone; the figures read above stay.
    end;

    return coalesce((
        select jsonb_agg(jsonb_build_object(
                   'employee_id', e.id,
                   'employee_name', btrim(e.first_name || ' ' || e.last_name),
                   -- Founders carry no balance.
                   'balance_before', case when not f.founder then round((v_before->>(e.id::text))::numeric, 2) end,
                   'balance_after', case when not f.founder then round((v_after->>(e.id::text))::numeric, 2) end,
                   'leaves', l.leaves,
                   'unrequested_days', u.days)
               order by e.first_name, e.last_name)
          from public.employees e
         cross join lateral (select public.leaves_is_founder(e.id) as founder) f
         cross join lateral (
               select coalesce(jsonb_agg(g.leave order by g.start_date), '[]'::jsonb) as leaves
                 from (
                     select lr.start_date,
                            jsonb_build_object(
                                'id', lr.id, 'leave_type', lr.leave_type,
                                'start_date', lr.start_date, 'end_date', lr.end_date,
                                'days', jsonb_agg(jsonb_build_object(
                                    'date', d->>'date', 'from_code', d->>'from_code', 'to_code', d->>'to_code',
                                    'still_charged', lr.leave_type = 'annual' and v_charged @> jsonb_build_array(
                                        jsonb_build_object('employee_id', e.id, 'date', d->>'date')))
                                  order by d->>'date')) as leave
                       from jsonb_array_elements(v_days) d
                       join public.leave_requests lr on lr.id = (d->>'leave_request_id')::uuid
                      where (d->>'employee_id')::uuid = e.id
                      group by lr.id
                 ) g
         ) l
         cross join lateral (
               select coalesce(jsonb_agg(d->>'date' order by d->>'date'), '[]'::jsonb) as days
                 from jsonb_array_elements(v_unrequested) d
                where (d->>'employee_id')::uuid = e.id
         ) u
         where e.id = any(v_ids)
           and (jsonb_array_length(l.leaves) > 0
                or (not f.founder and (v_before->>(e.id::text))::numeric
                                       is distinct from (v_after->>(e.id::text))::numeric))
    ), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. The two ways a person changes a cell. As in 20260926000400_schedules.sql,
--    through schedules_change_cell, and the log names who the cell belongs to.
-- ---------------------------------------------------------------------------

create or replace function public.set_schedule_cell(
    p_schedule_id uuid,
    p_employee_id uuid,
    p_date date,
    p_shift_code text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
    v_schedule public.work_schedules%rowtype;
    v_code text := nullif(p_shift_code, '');
    v_assignment_id uuid;
    v_change jsonb;
    v_name text;
begin
    if v_code is not null and not public.schedules_valid_code(v_code) then
        raise exception 'shift_code: ''%'' is not a shift code', v_code using errcode = 'PT422';
    end if;
    if not public.is_admin() then
        raise exception 'Admin only' using errcode = 'PT403';
    end if;

    select * into v_schedule from public.work_schedules where id = p_schedule_id;
    if not found then
        raise exception 'Schedule not found' using errcode = 'PT404';
    end if;
    if p_date < v_schedule.start_date or p_date > v_schedule.end_date then
        raise exception 'Date falls outside this schedule period' using errcode = 'P0001';
    end if;

    v_change := public.schedules_change_cell(p_schedule_id, p_employee_id, p_date, v_code);
    v_assignment_id := (v_change->>'assignment_id')::uuid;
    perform public.notifications_leave_days_changed(v_change->'leave_days', null);

    select btrim(e.first_name || ' ' || e.last_name) into v_name
      from public.employees e where e.id = p_employee_id;

    perform public.log_activity(
        'SCHEDULE_CELL_UPDATED',
        format('Set %s on %s from %s to %s in ''%s''', coalesce(v_name, 'an employee'), p_date,
               coalesce(v_change->>'from_code', '(empty)'), coalesce(v_code, '(empty)'), v_schedule.name)
            || coalesce((select format(' (approved %s leave, %s to %s)',
                                       replace(lr.leave_type, '_', ' '), lr.start_date, lr.end_date)
                           from jsonb_array_elements(v_change->'leave_days') d
                           join public.leave_requests lr on lr.id = (d->>'leave_request_id')::uuid
                          limit 1), ''),
        p_schedule_id
    );

    if v_assignment_id is null then
        return null;
    end if;
    return (
        select jsonb_build_object(
            'id', a.id, 'schedule_id', a.schedule_id, 'employee_id', a.employee_id,
            'employee_name', e.first_name || ' ' || e.last_name,
            'date', a.date, 'shift_code', a.shift_code,
            'start_time', a.start_time, 'end_time', a.end_time
        )
        from public.shift_assignments a
        left join public.employees e on e.id = a.employee_id
        where a.id = v_assignment_id
    );
end;
$$;

create or replace function public.review_shift_change(
    p_request_id uuid,
    p_approved_item_ids uuid[] default null,
    p_rejected_item_ids uuid[] default null,
    p_review_note text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
    v_request public.shift_change_requests%rowtype;
    v_pending uuid[];
    v_approved uuid[];
    v_rejected uuid[] := coalesce(p_rejected_item_ids, '{}'::uuid[]);
    v_clash text[];
    v_unknown text[];
    v_applied int := 0;
    v_status text;
    v_item record;
    v_leave_days jsonb := '[]'::jsonb;
begin
    -- ShiftChangeReview's own validation.
    select array_agg(distinct x::text) into v_clash
      from unnest(coalesce(p_approved_item_ids, '{}'::uuid[])) x
     where x = any(v_rejected);
    if v_clash is not null then
        raise exception 'item(s) both approved and rejected: %', public.schedules_pylist(v_clash)
            using errcode = 'PT422';
    end if;
    if length(p_review_note) > 500 then
        raise exception 'review_note: String should have at most 500 characters' using errcode = 'PT422';
    end if;

    if not public.is_admin() then
        raise exception 'Admin only' using errcode = 'PT403';
    end if;

    select * into v_request from public.shift_change_requests where id = p_request_id;
    if not found then
        raise exception 'Change request not found' using errcode = 'PT404';
    end if;
    if v_request.status = 'cancelled' then
        raise exception 'This proposal was withdrawn' using errcode = 'P0001';
    end if;

    select coalesce(array_agg(id), '{}'::uuid[]) into v_pending
      from public.shift_change_items
     where request_id = p_request_id and status = 'pending';
    if cardinality(v_pending) = 0 then
        raise exception 'Every day in this proposal has already been reviewed' using errcode = 'P0001';
    end if;

    -- No selection at all: accept the proposal wholesale.
    if p_approved_item_ids is null and cardinality(v_rejected) = 0 then
        v_approved := v_pending;
    else
        v_approved := coalesce(p_approved_item_ids, '{}'::uuid[]);
    end if;

    select array_agg(distinct x::text) into v_unknown
      from unnest(v_approved || v_rejected) as x
     where not (x = any(v_pending));
    if v_unknown is not null then
        raise exception 'These days are not pending in this proposal: %', public.schedules_pylist(v_unknown)
            using errcode = 'P0001';
    end if;

    for v_item in
        select i.id, i.employee_id, i.date, i.requested_code
          from public.shift_change_items i
         where i.id = any(v_approved)
    loop
        v_leave_days := v_leave_days || (public.schedules_change_cell(
            v_request.schedule_id, v_item.employee_id, v_item.date, v_item.requested_code)->'leave_days');
        update public.shift_change_items set status = 'approved', updated_at = now()
         where id = v_item.id;
        v_applied := v_applied + 1;
    end loop;

    perform public.notifications_leave_days_changed(v_leave_days, v_request.requested_by_id);

    update public.shift_change_items set status = 'rejected', updated_at = now()
     where id = any(v_rejected);

    update public.shift_change_requests
       set review_note = coalesce(nullif(p_review_note, ''), review_note),
           reviewed_by_id = auth.uid(),
           reviewed_at = (now() at time zone 'utc'),
           updated_at = now()
     where id = p_request_id;

    v_status := public.recompute_change_status(p_request_id);

    perform public.log_activity(
        'SHIFT_CHANGE_REVIEWED',
        format('Reviewed roster proposal: %s day(s) approved, %s rejected (%s)',
               v_applied, (select count(distinct x) from unnest(v_rejected) x), v_status),
        p_request_id
    );

    return coalesce(public.change_requests_json(array[p_request_id]) -> 0, 'null'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. The generator and the office-day fill.
-- ---------------------------------------------------------------------------

create or replace function public.schedules_apply_roster_pattern(
    p_employee_ids uuid[],
    p_pattern jsonb,
    p_start_date date,
    p_end_date date,
    p_offset_days int default 0,
    p_overwrite boolean default true,
    p_apply_public_holidays boolean default true,
    p_continue_rotation boolean default true,
    p_weekdays_only boolean default false
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
    v_cycle text[];
    v_n int;
    v_holidays date[] := '{}'::date[];
    v_emp uuid;
    v_pos int;
    v_offset int;
    v_resumed int;
    v_weekday_index int;
    v_day date;
    v_weekend boolean;
    v_code text;
    v_leave_id uuid;
    v_leave_code text;
    v_month date;
    v_sched uuid;
    v_existing uuid;
    v_written int := 0;
    v_skipped int := 0;
    v_touched uuid[] := '{}'::uuid[];
    v_label text;
begin
    -- RosterPatternRequest's validation.
    if p_employee_ids is null or cardinality(p_employee_ids) = 0 then
        raise exception 'employee_ids: List should have at least 1 item after validation, not 0'
            using errcode = 'PT422';
    end if;
    if p_pattern is null or jsonb_typeof(p_pattern) <> 'array' or jsonb_array_length(p_pattern) = 0 then
        raise exception 'pattern: List should have at least 1 item after validation, not 0'
            using errcode = 'PT422';
    end if;
    if exists (
        select 1 from jsonb_array_elements(p_pattern) b
         where not coalesce(public.schedules_valid_code(b->>'shift_code'), false)
            or coalesce((b->>'days')::int, 0) not between 1 and 60
    ) then
        raise exception 'pattern: each block needs a shift code and 1 to 60 days' using errcode = 'PT422';
    end if;
    if p_start_date is null or p_end_date is null then
        raise exception 'start_date and end_date are required' using errcode = 'PT422';
    end if;
    if p_end_date < p_start_date then
        raise exception 'end_date must be on or after start_date' using errcode = 'PT422';
    end if;

    if not public.is_admin() then
        raise exception 'Admin only' using errcode = 'PT403';
    end if;

    -- Flatten [{DS,4},{NS,4},{B,4}] into a 12-entry cycle.
    select array_agg(e.elem->>'shift_code' order by e.ord, g)
      into v_cycle
      from jsonb_array_elements(p_pattern) with ordinality as e(elem, ord)
     cross join lateral generate_series(1, (e.elem->>'days')::int) g;
    v_n := array_length(v_cycle, 1);

    perform public.ensure_month_schedules(p_start_date, p_end_date);

    -- A holiday replaces a code only for people who do not work them: the
    -- office-day staff. The rotating crew works through.
    if p_apply_public_holidays and p_weekdays_only then
        select coalesce(array_agg(h.date), '{}'::date[]) into v_holidays
          from public.public_holidays h
         where h.date between p_start_date and p_end_date and h.is_national;
    end if;

    for v_emp, v_pos in
        select t.id, (t.ord - 1)::int
          from unnest(p_employee_ids) with ordinality as t(id, ord)
         order by t.ord
    loop
        v_offset := v_pos * coalesce(p_offset_days, 0);
        -- Pick each person up where the roster left them, unless told otherwise.
        if p_continue_rotation and not p_weekdays_only then
            v_resumed := public.schedules_continuation_offset(v_emp, v_cycle, p_start_date);
            if v_resumed is not null then
                v_offset := v_resumed;
            end if;
        end if;

        v_weekday_index := 0;
        v_month := null;
        v_day := p_start_date;
        while v_day <= p_end_date loop
            if v_month is distinct from date_trunc('month', v_day)::date then
                v_month := date_trunc('month', v_day)::date;
                select s.id into v_sched
                  from public.work_schedules s
                 where date_trunc('month', s.start_date)::date = v_month
                 order by s.start_date, s.created_at
                 limit 1;
            end if;

            -- Saturday and Sunday are Break for office staff, not blank.
            v_weekend := extract(isodow from v_day) >= 6;
            if v_day = any(v_holidays) then
                v_code := 'PH';
            elsif p_weekdays_only then
                if v_weekend then
                    v_code := 'B';
                else
                    v_code := v_cycle[(v_weekday_index % v_n) + 1];
                    v_weekday_index := v_weekday_index + 1;
                end if;
            else
                v_code := v_cycle[((((v_day - p_start_date) + v_offset) % v_n) + v_n) % v_n + 1];
            end if;

            select a.id into v_existing
              from public.shift_assignments a
             where a.employee_id = v_emp and a.date = v_day
             order by (a.schedule_id = v_sched) desc
             limit 1;

            if v_existing is not null and not p_overwrite then
                v_skipped := v_skipped + 1;
            else
                -- Approved leave on the roster wins over a working day; the
                -- pattern's code is what cancelling it gives back.
                v_leave_id := null;
                if v_code in (select code from public.shift_codes where is_working) then
                    select lr.id, public.leaves_roster_code(lr.leave_type)
                      into v_leave_id, v_leave_code
                      from public.leave_requests lr
                     where lr.employee_id = v_emp
                       and lr.status = 'approved'
                       and lr.on_roster
                       and v_day between lr.start_date and lr.end_date
                     order by lr.reviewed_at desc
                     limit 1;
                end if;
                if v_leave_id is not null then
                    insert into public.leave_roster_cells
                        (leave_request_id, employee_id, date, leave_code, previous_code)
                    values (v_leave_id, v_emp, v_day, v_leave_code, v_code)
                    on conflict (leave_request_id, date)
                        do update set previous_code = excluded.previous_code,
                                      leave_code = excluded.leave_code;
                    v_code := v_leave_code;
                end if;

                -- The cell is drawn afresh: what somebody changed on it
                -- before is no longer what it holds.
                delete from public.leave_day_changes c
                 where c.employee_id = v_emp and c.date = v_day;

                if v_existing is not null then
                    update public.shift_assignments
                       set shift_code = v_code, schedule_id = v_sched, updated_at = now()
                     where id = v_existing;
                else
                    insert into public.shift_assignments (id, schedule_id, employee_id, date, shift_code)
                    values (gen_random_uuid(), v_sched, v_emp, v_day, v_code);
                end if;
                v_written := v_written + 1;
                if not (v_sched = any(v_touched)) then
                    v_touched := v_touched || v_sched;
                end if;
            end if;

            v_day := v_day + 1;
        end loop;
    end loop;

    select string_agg(format('%sx %s', elem->>'days', elem->>'shift_code'), ' / ' order by ord)
      into v_label
      from jsonb_array_elements(p_pattern) with ordinality as x(elem, ord);

    perform public.log_activity(
        'SCHEDULE_PATTERN_APPLIED',
        format('Applied rotation [%s] to %s employee(s) from %s to %s (%s cells)',
               v_label, cardinality(p_employee_ids), p_start_date, p_end_date, v_written)
    );

    return jsonb_build_object(
        'schedules_touched', cardinality(v_touched),
        'cells_written', v_written,
        'cells_skipped', v_skipped
    );
end;
$$;

-- As in 20261016000300, and approved leave wins over a working day: D is what
-- cancelling it gives back.
create or replace function public.schedules_fill_office_days(
    p_employee_id uuid default null,
    p_schedule_id uuid default null
)
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    n int;
begin
    with blank as materialized (
        select gen_random_uuid() as id, s.id as schedule_id, e.id as employee_id, g.d::date as day,
               public.schedules_office_code(g.d::date) as code
          from public.employees e
          join public.work_schedules s
            on (p_schedule_id is null or s.id = p_schedule_id)
           and s.end_date >= coalesce(e.date_of_joining, s.start_date)
         cross join lateral generate_series(greatest(s.start_date, coalesce(e.date_of_joining, s.start_date)),
                                            s.end_date, interval '1 day') g(d)
         where (p_employee_id is null or e.id = p_employee_id)
           and e.is_active
           and e.work_pattern = 'office_day'
           and not coalesce(e.is_backup_engineer, false)
           and public.schedules_carries_a_roster(e)
           -- Only a row with nothing in this period: one that holds anything was
           -- drawn by hand and is left as it is.
           and not exists (select 1 from public.shift_assignments a
                            where a.employee_id = e.id and a.schedule_id = s.id)
           -- Nor a day this person holds in another period.
           and not exists (select 1 from public.shift_assignments a
                            where a.employee_id = e.id and a.date = g.d::date)
    ),
    planned as materialized (
        select b.*, l.leave_id, l.leave_code
          from blank b
          left join lateral (
                select lr.id as leave_id, public.leaves_roster_code(lr.leave_type) as leave_code
                  from public.leave_requests lr
                 where lr.employee_id = b.employee_id
                   and lr.status = 'approved'
                   and lr.on_roster
                   and b.day between lr.start_date and lr.end_date
                   and b.code in (select code from public.shift_codes where is_working)
                 order by lr.reviewed_at desc
                 limit 1
          ) l on true
    ),
    written as (
        insert into public.shift_assignments (id, schedule_id, employee_id, date, shift_code)
        select p.id, p.schedule_id, p.employee_id, p.day, coalesce(p.leave_code, p.code)
          from planned p
        on conflict do nothing
        returning id, employee_id, date
    ),
    remembered as (
        insert into public.leave_roster_cells (leave_request_id, employee_id, date, leave_code, previous_code)
        select distinct on (p.leave_id, p.day) p.leave_id, p.employee_id, p.day, p.leave_code, p.code
          from planned p
          join written w on w.id = p.id
         where p.leave_id is not null
        on conflict (leave_request_id, date)
            do update set previous_code = excluded.previous_code, leave_code = excluded.leave_code
    ),
    forgotten as (
        delete from public.leave_day_changes c
         using written w
         where c.employee_id = w.employee_id and c.date = w.date
    )
    select count(*)::int into n from written;
    return n;
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. The request's panel. As in 20261009000100_notifications_phase_3.sql, plus the
--    changed days.
-- ---------------------------------------------------------------------------

create or replace function public.leaves_get(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
    v_request public.leave_requests%rowtype;
    v_own boolean;
    v_reviewer boolean;
begin
    perform public.people_require_user();
    select * into v_request from public.leave_requests where id = p_id;
    if not found then
        raise exception 'Leave request not found' using errcode = 'PT404';
    end if;

    v_own := exists (select 1 from public.employees e
                      where e.id = v_request.employee_id and e.user_id = auth.uid());
    v_reviewer := not v_own and public.leaves_can_view_as_reviewer(p_id);
    if not v_own and not v_reviewer then
        raise exception 'Access denied' using errcode = 'PT403';
    end if;

    return public.leave_request_json(p_id) || jsonb_build_object(
        'is_mine', v_own,
        'can_review', v_reviewer and v_request.status = 'pending',
        'can_cancel', v_own and v_request.status in ('pending', 'approved'),
        -- Days somebody changed on the roster after it was approved.
        'changed_days', coalesce((
            select jsonb_agg(jsonb_build_object(
                       'date', c.date, 'from_code', c.from_code, 'to_code', c.to_code,
                       'changed_by_name', c.changed_by_name, 'changed_at', c.changed_at)
                   order by c.date)
              from public.leave_day_changes c
             where c.leave_request_id = p_id), '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. Office months already filled over approved leave.
--
-- A working cell on a leave day with no leave_roster_cells record was written
-- by the fill after the approval: it takes the leave's code. One with a record
-- was the leave's, and a person changed it since: it stays.
-- ---------------------------------------------------------------------------

do $$
declare
    n int;
begin
    with filled as materialized (
        select a.id, lr.id as leave_id, a.employee_id, a.date, a.shift_code,
               public.leaves_roster_code(lr.leave_type) as leave_code
          from public.leave_requests lr
          join public.employees e on e.id = lr.employee_id and e.work_pattern = 'office_day'
          join public.shift_assignments a
            on a.employee_id = lr.employee_id and a.date between lr.start_date and lr.end_date
         where lr.status = 'approved'
           and lr.on_roster
           and a.shift_code in (select code from public.shift_codes where is_working)
           and public.leaves_is_leave_day(a.employee_id, a.date)
           and not exists (select 1 from public.leave_roster_cells r
                            where r.leave_request_id = lr.id and r.date = a.date)
           and not exists (select 1 from public.leave_day_changes c
                            where c.leave_request_id = lr.id and c.date = a.date)
    ),
    remembered as (
        insert into public.leave_roster_cells (leave_request_id, employee_id, date, leave_code, previous_code)
        select distinct on (f.leave_id, f.date) f.leave_id, f.employee_id, f.date, f.leave_code, f.shift_code
          from filled f
        on conflict (leave_request_id, date) do nothing
    )
    update public.shift_assignments a
       set shift_code = f.leave_code, updated_at = now()
      from filled f
     where a.id = f.id;
    get diagnostics n = row_count;
    raise notice 'office-day cells given back to approved leave: %', n;
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants. The helpers run only inside the security-definer functions; the
-- check refuses anyone but an administrator itself.
-- ---------------------------------------------------------------------------
revoke all on function public.leaves_charged_days(uuid[], date)                  from public, anon, authenticated;
revoke all on function public.leaves_day_taken_off(uuid, date, text, text)       from public, anon, authenticated;
revoke all on function public.schedules_change_cell(uuid, uuid, date, text)      from public, anon, authenticated;
revoke all on function public.notifications_leave_days_changed(jsonb, uuid)      from public, anon, authenticated;
revoke all on function public.schedules_edit_effect(uuid, jsonb)                 from public, anon;
grant execute on function public.schedules_edit_effect(uuid, jsonb)              to authenticated;

commit;
