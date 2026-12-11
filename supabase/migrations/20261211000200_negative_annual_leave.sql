-- ===========================================================================
-- Annual leave may go below zero, and the approver decides.
--
-- A request for more annual leave than the balance was refused before anybody
-- could consider it, on the Leave page and on the roster alike. It now goes to
-- the approver like any other, and the approver is shown what it would leave.
--
--   * submit_leave_request() and propose_shift_changes() no longer refuse for
--     lack of annual leave. A limit stored for another type (study) stays.
--   * leaves_annual_after(): the annual balance a request would leave, as at
--     31 December of the year it starts in. The form (leaves_working_days), the
--     queue (leaves_pending_approvals) and the request's panel
--     (leaves_request_balance) all show this one figure.
--   * schedules_annual_after(): the same for a roster proposal, as at the end
--     of the roster period, which is the grid's Annual column. Administrators
--     only, through change_requests_json().
--
-- Both read the balance from leaves_annual_position() and
-- schedules_leave_and_loading(), and change neither. leaves_get() is left
-- alone: 20261211000100 redefines it.
--
-- Otherwise the functions are as in 20260926000300_leaves.sql,
-- 20260926000400_schedules.sql and 20260930000800_leave_working_days.sql.
--
-- Safe to re-run.
-- ===========================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. What a leave request would leave.
-- ---------------------------------------------------------------------------

-- The balance at 31 December of the start year, less the days approving would
-- charge: a leave day with no roster cell, or one whose cell is a working code
-- and so becomes AL. A day already AL by then is in the balance already. A
-- request across the new year is charged in full here. No row for a founder.
create or replace function public.leaves_annual_after(p_employee_id uuid, p_start date, p_end date)
returns table (balance numeric, as_at date)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    with y as (select make_date(extract(year from p_start)::int, 12, 31) as year_end),
    charged as (
        select count(*)::int as n
          from y, generate_series(p_start, p_end, interval '1 day') g(d)
          left join lateral (
                select bool_or(a.shift_code = 'AL') as al,
                       bool_or(sc.is_working) as working
                  from public.shift_assignments a
                  left join public.shift_codes sc on sc.code = a.shift_code
                 where a.employee_id = p_employee_id and a.date = g.d::date
                having count(*) > 0
          ) c on true
         where public.leaves_is_leave_day(p_employee_id, g.d::date)
           and case when c.al is null then true
                    when c.al then g.d::date > y.year_end
                    else c.working end
    )
    select round(p.remaining - charged.n, 2), y.year_end
      from y, charged, public.leaves_annual_position(p_employee_id, y.year_end) p
     where not public.leaves_is_founder(p_employee_id);
$$;

-- The two fields as the API carries them; null where there is no balance.
create or replace function public.leaves_annual_after_json(p_employee_id uuid, p_start date, p_end date)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    select jsonb_build_object('annual_after', x.balance, 'annual_after_at', x.as_at)
      from (select 1) one
      left join public.leaves_annual_after(p_employee_id, p_start, p_end) x on true;
$$;

-- GET /leaves/working-days: as before, plus the balance the dates would leave.
create or replace function public.leaves_working_days(p_start date, p_end date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
    v_employee public.employees%rowtype := public.leaves_require_employee();
begin
    if p_start is null or p_end is null or p_end < p_start then
        return jsonb_build_object('days', 0);
    end if;
    if p_end - p_start > 366 then
        raise exception 'A leave request can cover at most a year.' using errcode = 'PT422';
    end if;
    return jsonb_build_object('days', public.leaves_count_days(v_employee.id, p_start, p_end))
        || public.leaves_annual_after_json(v_employee.id, p_start, p_end);
end;
$$;


-- GET /leaves/{id}/balance: what a pending annual request would leave, for the
-- person who asked and whoever may review it. Null once it is decided.
create or replace function public.leaves_request_balance(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
    v_request public.leave_requests%rowtype;
begin
    perform public.people_require_user();
    select * into v_request from public.leave_requests where id = p_id;
    if not found then
        raise exception 'Leave request not found' using errcode = 'PT404';
    end if;
    if not public.leaves_can_view_as_reviewer(p_id)
       and not exists (select 1 from public.employees e
                        where e.id = v_request.employee_id and e.user_id = auth.uid()) then
        raise exception 'Access denied' using errcode = 'PT403';
    end if;

    if v_request.leave_type <> 'annual' or v_request.status <> 'pending' then
        return jsonb_build_object('annual_after', null, 'annual_after_at', null);
    end if;
    return public.leaves_annual_after_json(v_request.employee_id, v_request.start_date, v_request.end_date);
end;
$$;

-- GET /leaves/pending-approvals: as before, plus the balance on annual requests.
create or replace function public.leaves_pending_approvals(
    p_page int default 1,
    p_page_size int default 20
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
    v_me public.employees%rowtype;
    v_has_me boolean;
    v_all boolean;
    v_total int;
    v_items jsonb;
begin
    perform public.leaves_check_paging(p_page, p_page_size);

    select * into v_me from public.employees where user_id = auth.uid() limit 1;
    v_has_me := found;
    v_all := public.is_admin() or (v_has_me and v_me.is_management_role);

    if not v_all and not v_has_me then
        return jsonb_build_object('items', '[]'::jsonb, 'total', 0,
                                  'page', p_page, 'page_size', p_page_size);
    end if;

    with queue as (
        select lr.id, lr.created_at, lr.employee_id, lr.leave_type, lr.start_date, lr.end_date
          from public.leave_requests lr
          join public.employees e on e.id = lr.employee_id
         where lr.status = 'pending'
           and case when v_all
                    then (not v_has_me or lr.employee_id <> v_me.id)
                    else e.manager_id = v_me.id
               end
    ),
    page as (
        select q.* from queue q
         order by q.created_at asc
        offset (p_page - 1) * p_page_size
         limit p_page_size
    )
    select (select count(*)::int from queue),
           coalesce((select jsonb_agg(public.leave_request_json(x.id)
                                  || case when x.leave_type = 'annual'
                                          then public.leaves_annual_after_json(x.employee_id, x.start_date, x.end_date)
                                          else '{}'::jsonb end
                                  order by x.created_at asc)
                       from page x), '[]'::jsonb)
      into v_total, v_items;

    return jsonb_build_object('items', v_items, 'total', v_total,
                              'page', p_page, 'page_size', p_page_size);
end;
$$;


-- ---------------------------------------------------------------------------
-- 2. Submitting no longer looks at the annual balance.
-- ---------------------------------------------------------------------------

create or replace function public.submit_leave_request(p_payload jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
    v_employee public.employees%rowtype := public.leaves_require_employee();
    v_leave_type text := p_payload->>'leave_type';
    v_start date;
    v_end date;
    v_days double precision;
    v_reason text := p_payload->>'reason';
    v_year int;
    v_balance public.leave_balances%rowtype;
    v_id uuid := gen_random_uuid();
begin
    -- Request validation (the Pydantic schema's 422s).
    if v_leave_type is null or not exists (select 1 from public.leaves_rules() r where r.value = v_leave_type) then
        raise exception 'Invalid leave_type ''%''', coalesce(v_leave_type, '') using errcode = 'PT422';
    end if;
    begin
        v_start := (p_payload->>'start_date')::date;
        v_end := (p_payload->>'end_date')::date;
    exception when others then
        raise exception 'Invalid start_date or end_date' using errcode = 'PT422';
    end;
    if v_start is null or v_end is null then
        raise exception 'start_date and end_date are required' using errcode = 'PT422';
    end if;
    if v_end < v_start then
        raise exception 'end_date must be on or after start_date' using errcode = 'PT422';
    end if;
    -- Counted here, from the roster and the holiday calendar; whatever the
    -- browser sent as days_requested is not trusted.
    v_days := public.leaves_count_days(v_employee.id, v_start, v_end);
    if v_days <= 0 then
        raise exception 'There are no working days between those dates.' using errcode = 'PT422';
    end if;

    v_year := extract(year from v_start)::int;

    if public.leaves_is_founder(v_employee.id) then
        raise exception 'Founders do not carry a leave balance.' using errcode = 'PT403';
    end if;

    -- Annual leave may go below zero: the approver sees the balance the request
    -- would leave (leaves_annual_after) and decides. A limit stored for another
    -- type is a fixed grant, and still refuses.
    if v_leave_type <> 'annual' then
        perform public.leaves_seed_balances(v_employee.id, v_year);
        select * into v_balance from public.leave_balances
         where employee_id = v_employee.id and leave_type = v_leave_type and year = v_year;
        if found and (v_balance.total_days - v_balance.used_days) < v_days then
            raise exception 'Insufficient % leave balance. Remaining: %, Requested: %',
                v_leave_type,
                public.leaves_pyfloat(v_balance.total_days - v_balance.used_days),
                public.leaves_pyfloat(v_days)
                using errcode = 'PT400';
        end if;
    end if;

    if exists (
        select 1 from public.leave_requests lr
         where lr.employee_id = v_employee.id
           and lr.status in ('pending', 'approved')
           and lr.start_date <= v_end
           and lr.end_date >= v_start
    ) then
        raise exception 'Overlapping leave request already exists for the selected dates'
            using errcode = 'PT409';
    end if;

    insert into public.leave_requests (
        id, employee_id, leave_type, start_date, end_date, days_requested, reason, status
    )
    values (v_id, v_employee.id, v_leave_type, v_start, v_end, v_days, v_reason, 'pending');

    perform public.log_activity(
        'LEAVE_REQUESTED',
        format('%s %s requested %s day(s) of %s leave',
               v_employee.first_name, v_employee.last_name,
               public.leaves_pyfloat(v_days), v_leave_type),
        v_id
    );

    return public.leave_request_json(v_id);
end;
$$;


-- ---------------------------------------------------------------------------
-- 3. The same on the roster.
-- ---------------------------------------------------------------------------

-- Per person given AL by a proposal's pending days: their balance at the end of
-- the period if every pending day is approved. A day an approved annual request
-- already charges, because it has no cell, costs nothing more when it becomes AL
-- and is not given back when its AL is cleared.
create or replace function public.schedules_annual_after(p_request_id uuid)
returns table (employee_id uuid, employee_name text, balance numeric, as_at date)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    with days as (
        select i.employee_id, i.requested_code, a.shift_code as cell,
               s.start_date, s.end_date,
               public.leaves_is_leave_day(i.employee_id, i.date)
               and exists (select 1 from public.leave_requests lr
                            where lr.employee_id = i.employee_id
                              and lr.leave_type = 'annual'
                              and lr.status = 'approved'
                              and i.date between lr.start_date and lr.end_date) as on_leave
          from public.shift_change_items i
          join public.shift_change_requests r on r.id = i.request_id
          join public.work_schedules s on s.id = r.schedule_id
          left join public.shift_assignments a
            on a.schedule_id = r.schedule_id and a.employee_id = i.employee_id and a.date = i.date
         where i.request_id = p_request_id
           and i.status = 'pending'
    ),
    net as (
        select d.employee_id, d.start_date, d.end_date,
               count(*) filter (where d.requested_code = 'AL' and d.cell is distinct from 'AL'
                                  and not (d.cell is null and d.on_leave))
               - count(*) filter (where d.cell = 'AL' and d.requested_code is distinct from 'AL'
                                    and not (d.requested_code is null and d.on_leave)) as extra
          from days d
         group by d.employee_id, d.start_date, d.end_date
        having bool_or(d.requested_code = 'AL')
    )
    select n.employee_id, e.first_name || ' ' || e.last_name,
           round(b.balance - n.extra, 2), n.end_date
      from net n
      join public.employees e on e.id = n.employee_id
     cross join lateral public.schedules_leave_and_loading(array[n.employee_id], n.start_date, n.end_date) b
     where not public.leaves_is_founder(n.employee_id);
$$;

create or replace function public.change_requests_json(p_ids uuid[])
returns jsonb
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
    select coalesce(
        jsonb_agg(
            jsonb_build_object(
                'id', r.id,
                'schedule_id', r.schedule_id,
                'status', r.status,
                'reason', r.reason,
                'review_note', r.review_note,
                'requested_by_id', r.requested_by_id,
                'requested_by_name', ru.full_name,
                'reviewed_by_id', r.reviewed_by_id,
                'reviewed_by_name', vu.full_name,
                'reviewed_at', r.reviewed_at,
                'created_at', r.created_at,
                'items', coalesce(items.arr, '[]'::jsonb),
                'annual_after', coalesce(annual.arr, '[]'::jsonb)
            )
            order by r.created_at desc
        ),
        '[]'::jsonb
    )
    from public.shift_change_requests r
    left join public.users ru on ru.id = r.requested_by_id
    left join public.users vu on vu.id = r.reviewed_by_id
    left join lateral (
        select jsonb_agg(
                   jsonb_build_object(
                       'id', i.id,
                       'employee_id', i.employee_id,
                       'employee_name', e.first_name || ' ' || e.last_name,
                       'date', i.date,
                       'current_code', i.current_code,
                       'requested_code', i.requested_code,
                       'status', i.status
                   )
                   order by i.date, e.first_name, e.last_name
               ) as arr
          from public.shift_change_items i
          left join public.employees e on e.id = i.employee_id
         where i.request_id = r.id
    ) items on true
    -- Administrators only: a proposal may hold several people's rows, and its
    -- other readers are not shown a colleague's balance.
    left join lateral (
        select jsonb_agg(jsonb_build_object(
                   'employee_id', x.employee_id,
                   'employee_name', x.employee_name,
                   'balance', x.balance,
                   'as_at', x.as_at) order by x.employee_name) as arr
          from public.schedules_annual_after(r.id) x
         where r.status = 'pending' and public.is_admin()
    ) annual on true
    where r.id = any(p_ids);
$$;

create or replace function public.propose_shift_changes(
    p_schedule_id uuid,
    p_items jsonb,
    p_reason text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
    v_schedule public.work_schedules%rowtype;
    v_is_admin boolean := public.is_admin();
    v_employee_id uuid;
    v_request_id uuid := gen_random_uuid();
    v_item_count int;
    v_no_ops int;
    v_bad text;
    v_list text[];
    v_summary text;
begin
    -- The request model (ShiftChangeCreate) first: 1..200 items, each code a
    -- real one, no day twice, a reason of at most 500 characters.
    drop table if exists _proposed;
    create temporary table _proposed (
        employee_id uuid, day date, requested_code text, current_code text
    ) on commit drop;

    insert into _proposed (employee_id, day, requested_code)
    select (item->>'employee_id')::uuid, (item->>'date')::date, nullif(item->>'requested_code', '')
      from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) as item;

    select count(*) into v_item_count from _proposed;
    if v_item_count = 0 then
        raise exception 'items: List should have at least 1 item after validation, not 0' using errcode = 'PT422';
    end if;
    if v_item_count > 200 then
        raise exception 'items: List should have at most 200 items after validation, not %', v_item_count
            using errcode = 'PT422';
    end if;
    select string_agg(distinct requested_code, ', ') into v_bad
      from _proposed where requested_code is not null and not public.schedules_valid_code(requested_code);
    if v_bad is not null then
        raise exception 'requested_code: not a shift code: %', v_bad using errcode = 'PT422';
    end if;
    if v_item_count <> (select count(distinct (employee_id, day)) from _proposed) then
        raise exception 'the same day appears more than once in this proposal' using errcode = 'PT422';
    end if;
    if length(p_reason) > 500 then
        raise exception 'reason: String should have at most 500 characters' using errcode = 'PT422';
    end if;

    select * into v_schedule from public.work_schedules where id = p_schedule_id;
    if not found then
        raise exception 'Schedule not found' using errcode = 'PT404';
    end if;

    select array_agg(distinct day::text) into v_list
      from _proposed where day < v_schedule.start_date or day > v_schedule.end_date;
    if v_list is not null then
        raise exception 'These dates fall outside the period: %', public.schedules_pylist(v_list)
            using errcode = 'P0001';
    end if;

    -- Regular users may only propose against their own row, on a published period.
    if not v_is_admin then
        if v_schedule.status <> 'published' then
            raise exception 'Schedule not found' using errcode = 'PT404';
        end if;
        v_employee_id := public.schedules_employee_for_user(true);
        if exists (select 1 from _proposed where employee_id <> v_employee_id) then
            raise exception 'You can only propose changes to your own schedule' using errcode = 'PT403';
        end if;
    end if;

    -- A cell may sit in only one open proposal.
    select array_agg(i.date::text) into v_list
      from public.shift_change_items i
      join public.shift_change_requests r on r.id = i.request_id
      join _proposed p on p.employee_id = i.employee_id and p.day = i.date
     where r.schedule_id = p_schedule_id
       and i.status = 'pending';
    if v_list is not null then
        raise exception 'These days are already awaiting approval: %', public.schedules_pylist(v_list)
            using errcode = 'PT409';
    end if;

    update _proposed p
       set current_code = a.shift_code
      from public.shift_assignments a
     where a.schedule_id = p_schedule_id
       and a.employee_id = p.employee_id
       and a.date = p.day;

    delete from _proposed where current_code is not distinct from requested_code;
    get diagnostics v_no_ops = row_count;

    select count(*) into v_item_count from _proposed;
    if v_item_count = 0 then
        raise exception 'Nothing to change -- every day already has the code you asked for'
            using errcode = 'P0001';
    end if;

    -- Annual leave may go below zero: whoever reviews sees the balance this
    -- would leave (change_requests_json) and decides.

    insert into public.shift_change_requests (id, schedule_id, status, reason, requested_by_id)
    values (v_request_id, p_schedule_id, 'pending', p_reason, auth.uid());

    insert into public.shift_change_items
        (id, request_id, employee_id, date, current_code, requested_code, status)
    select gen_random_uuid(), v_request_id, p.employee_id, p.day,
           p.current_code, p.requested_code, 'pending'
      from _proposed p;

    v_summary := format('Proposed %s roster change(s) on ''%s''', v_item_count, v_schedule.name);
    if v_no_ops > 0 then
        v_summary := v_summary || format(' (%s day(s) already matched and were dropped)', v_no_ops);
    end if;
    perform public.log_activity('SHIFT_CHANGE_REQUESTED', v_summary, v_request_id);

    return coalesce(public.change_requests_json(array[v_request_id]) -> 0, 'null'::jsonb);
end;
$$;


-- ---------------------------------------------------------------------------
-- 4. Grants. The helpers are private: they answer for anybody they are given.
-- ---------------------------------------------------------------------------

revoke all on function public.leaves_annual_after(uuid, date, date)      from public, anon, authenticated;
revoke all on function public.leaves_annual_after_json(uuid, date, date) from public, anon, authenticated;
revoke all on function public.schedules_annual_after(uuid)               from public, anon, authenticated;
revoke all on function public.leaves_request_balance(uuid)               from public, anon;
grant execute on function public.leaves_request_balance(uuid)            to authenticated;

commit;
