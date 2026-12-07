-- ===========================================================================
-- Purchasing on pages. openspec/changes/purchasing-pages.
--
-- Three things change, none of them a purchasing rule:
--
--   * The view is asked for. A purchase opens on a page (the requester's, the
--     handling page, the checker's), and the page says which copy it wants.
--     The server checks that the caller holds that view and serves only its
--     copy, its actions and its document kinds. Someone from finance who
--     raised a request follows it as a requester like anyone else, and
--     handles it from the register.
--   * Petty cash leaves the flow. Finance declines a submitted request with a
--     reason instead of closing it as petty cash. The `petty_cash` status
--     goes; rows in it become declined ones.
--   * Notifications link to the page their recipient uses.
--
-- With no view asked for, a read still picks by role first (purchases_shape,
-- unchanged), so the finance and approver functions, which end in
-- purchases_get(id), keep returning the full copy and are not redefined.
--
-- Redefined here, each from 20261017000100 (no later migration defines a
-- purchases_* function):
--   purchases_can            + p_view; decline for close_petty_cash
--   purchases_doc_kinds      + p_view; the one-argument form is the union
--   purchases_milestone      the outcome `declined`; no petty_cash status
--   purchases_serialise      can and attachable for the shape; views
--   purchases_get            + p_view
--   purchases_mine           always the requester's copy
--   purchases_to_check       always the checker's copy
--   purchases_create / _update / _submit   return the requester's copy
--   purchases_cancel         finance from sourcing on; returns the right copy
--   purchases_receive        returns the checker's copy
--   purchases_document_add / _delete       + p_view
--   purchases_document_get, purchases_storage_can_read   any view held
--   purchases_notify, purchases_notify_requester         the new links
-- New: purchases_views, purchases_view, purchases_decline.
-- Dropped: purchases_close_petty_cash.
-- Safe to re-run.
-- ===========================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1. Petty cash is no longer a state of a purchase. What was closed that way
--    reads as declined; its `petty_cash` event stays in the history.
-- ---------------------------------------------------------------------------

update public.purchases
   set status = 'cancelled',
       cancel_reason = coalesce(cancel_reason, 'Closed as petty cash'),
       cancelled_at = coalesce(cancelled_at, updated_at)
 where status = 'petty_cash';

alter table public.purchases drop constraint if exists ck_purchases_status;
alter table public.purchases add constraint ck_purchases_status check (status in (
    'draft', 'submitted', 'sourcing', 'awaiting_approval', 'approved', 'ordered',
    'received', 'amount_review', 'matched', 'paid', 'cancelled'));

drop function if exists public.purchases_close_petty_cash(uuid, numeric);

-- ---------------------------------------------------------------------------
-- 2. The views a caller holds on a purchase, and the one to serve.
-- ---------------------------------------------------------------------------

-- requester: it is theirs. full: finance, the director, the approver.
-- checker: named on it, once it is ordered.
create or replace function public.purchases_views(r public.purchases)
returns text[]
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    select case when auth.uid() is null then '{}'::text[] else array_remove(array[
        case when r.requester_id = auth.uid() then 'requester' end,
        case when public.purchases_is_full_viewer() then 'full' end,
        case when r.checker_id = auth.uid()
                  and r.status in ('ordered', 'received', 'amount_review', 'matched', 'paid') then 'checker' end
    ], null) end;
$$;

-- The view asked for, when the caller holds it. With none asked for, the
-- role-first choice of purchases_shape.
create or replace function public.purchases_view(r public.purchases, p_view text)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    select case
        when p_view is null then public.purchases_shape(r)
        when p_view = any (public.purchases_views(r)) then p_view
    end;
$$;

-- What the caller may do next, from that page.
drop function if exists public.purchases_can(public.purchases);
create or replace function public.purchases_can(r public.purchases, p_view text)
returns text[]
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
    v_uid uuid := auth.uid();
    v_role text := public.purchases_role();
    v_out text[] := '{}';
begin
    if v_uid is null or p_view is null then
        return v_out;
    end if;
    if p_view = 'requester' then
        if r.requester_id = v_uid then
            if r.status = 'draft' then
                v_out := array['edit', 'delete', 'submit', 'cancel', 'add_document'];
            elsif r.status = 'submitted' then
                v_out := array['cancel', 'add_document'];
            end if;
        end if;
    elsif p_view = 'full' then
        if v_role = 'finance' then
            if r.status = 'submitted' then
                v_out := v_out || array['register', 'return', 'decline'];
            elsif r.status = 'sourcing' then
                v_out := v_out || array['source', 'send_for_approval'];
            elsif r.status = 'approved' then
                v_out := v_out || array['issue_order'];
            elsif r.status = 'ordered' then
                v_out := v_out || array['change_checker'];
            elsif r.status = 'received' then
                v_out := v_out || array['ask_amount'];
                if not (r.urgent and r.urgent_confirmed_at is null) then
                    v_out := v_out || array['match'];
                end if;
            end if;
            if r.status in ('sourcing', 'awaiting_approval', 'approved', 'ordered') then
                v_out := v_out || array['cancel'];
            end if;
            if r.status not in ('draft', 'paid', 'cancelled') then
                v_out := v_out || array['add_document'];
            end if;
        end if;
        if v_role = 'executive' then
            if r.status = 'awaiting_approval' then
                v_out := v_out || array['approve', 'send_back', 'reject'];
            end if;
            if r.urgent and r.urgent_confirmed_at is null
               and r.status in ('approved', 'ordered', 'received', 'amount_review') then
                v_out := v_out || array['confirm_urgent'];
            end if;
            if r.status = 'amount_review' then
                v_out := v_out || array['decide_amount'];
            end if;
        end if;
    elsif p_view = 'checker' then
        if r.checker_id = v_uid and r.status = 'ordered' then
            v_out := array['receive', 'add_document'];
        end if;
    end if;
    return array(select distinct x from unnest(v_out) x order by 1);
end;
$$;

-- The kinds the caller may attach from that page. The requester is never
-- asked for a kind: a file on the request is `request`, the urgent
-- screenshot `approval_evidence`.
create or replace function public.purchases_doc_kinds(r public.purchases, p_view text)
returns text[]
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
    if auth.uid() is null or p_view is null then
        return '{}'::text[];
    end if;
    if p_view = 'requester' and r.requester_id = auth.uid() and r.status in ('draft', 'submitted') then
        return array['request', 'approval_evidence'];
    end if;
    if p_view = 'full' and public.purchases_role() = 'finance' and r.status not in ('draft', 'paid', 'cancelled') then
        return array['quote', 'comparison', 'contract', 'invoice', 'tax_invoice', 'budget_exception',
                     'approval_evidence', 'delivery_note', 'delivery_photo', 'request', 'other'];
    end if;
    if p_view = 'checker' and r.checker_id = auth.uid() and r.status = 'ordered' then
        return array['delivery_photo', 'delivery_note'];
    end if;
    return '{}'::text[];
end;
$$;

-- Across every view the caller holds. The storage insert policy asks this:
-- it can't know which page the upload came from.
create or replace function public.purchases_doc_kinds(r public.purchases)
returns text[]
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    select coalesce(array(
        select distinct k
          from unnest(public.purchases_views(r)) v,
               unnest(public.purchases_doc_kinds(r, v)) k), '{}'::text[]);
$$;

-- ---------------------------------------------------------------------------
-- 3. Notifications link to the recipient's page.
-- ---------------------------------------------------------------------------

-- To finance, the approver and the checker. The checker's own kind opens the
-- check page; everything else opens the handling page.
create or replace function public.purchases_notify(
    p_to uuid[],
    p_kind text,
    p_tone text,
    p_purchase_id uuid,
    p_headline text,
    p_intro text,
    p_note text default null,
    p_note_by text default null,
    p_link_path text default null,
    p_link_label text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    r public.purchases;
    v_vendor text;
begin
    begin
        select * into r from public.purchases where id = p_purchase_id;
        select v.name into v_vendor from public.vendors v where v.id = r.vendor_id;
        perform public.notifications_enqueue(
            p_to,
            array_remove(array[auth.uid()], null),
            p_kind,
            coalesce(r.reference || ': ', '') || p_headline,
            public.notifications_payload(
                p_tone, 'Purchase ' || coalesce(r.reference, ''),
                p_headline,
                p_intro,
                array['Purchase', r.title,
                      'Order', coalesce(r.order_number, ''),
                      'Vendor', coalesce(v_vendor, ''),
                      'Requested by', coalesce(public.purchases_user_name(r.requester_id), '')],
                p_note, p_note_by,
                coalesce(p_link_path,
                         case when p_kind = 'purchase_check_needed' then '/purchasing/check/'
                              else '/purchasing/register/' end || r.id),
                coalesce(p_link_label,
                         case when p_kind = 'purchase_check_needed' then 'Record the delivery'
                              else 'Open the purchase' end)),
            'purchases', r.id);
    exception when others then
        raise warning 'purchases_notify %: %', p_kind, sqlerrm;
    end;
end;
$$;

-- The requester's notification: their purchase in general terms only -- its
-- title and numbers, never the vendor, an amount, the checker or the
-- approver. Not sent when the requester is the one acting.
create or replace function public.purchases_notify_requester(
    p_purchase_id uuid,
    p_kind text,
    p_tone text,
    p_headline text,
    p_intro text,
    p_note text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    r public.purchases;
begin
    begin
        select * into r from public.purchases where id = p_purchase_id;
        perform public.notifications_enqueue(
            array[r.requester_id],
            array_remove(array[auth.uid()], null),
            p_kind,
            coalesce(r.reference || ': ', '') || p_headline,
            public.notifications_payload(
                p_tone, 'Your purchase request',
                p_headline,
                p_intro,
                array['Request', r.title,
                      'Reference', coalesce(r.reference, ''),
                      'Order', coalesce(r.order_number, '')],
                p_note, null,
                '/purchasing/requests/' || r.id, 'Track your request'),
            'purchases', r.id);
    exception when others then
        raise warning 'purchases_notify_requester %: %', p_kind, sqlerrm;
    end;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Serialising.
-- ---------------------------------------------------------------------------

-- Where a purchase stands, in the requester's terms. A request finance
-- declined is a cancelled one with a `declined` event; one closed as petty
-- cash before this migration reads the same way.
create or replace function public.purchases_milestone(r public.purchases)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
    v_dates jsonb;
    v_current text;
    v_outcome text;
    v_note text;
    v_returned timestamptz;
    v_submitted timestamptz;
begin
    select jsonb_build_object(
               'submitted', min(e.created_at) filter (where e.kind = 'submitted'),
               'approved', coalesce(min(e.created_at) filter (where e.kind = 'approved'),
                                    case when r.urgent then min(e.created_at) filter (where e.kind = 'registered') end),
               'ordered', min(e.created_at) filter (where e.kind = 'ordered'),
               'delivered', min(e.created_at) filter (where e.kind = 'grn_accepted'),
               'done', min(e.created_at) filter (where e.kind = 'paid')),
           max(e.created_at) filter (where e.kind = 'returned'),
           max(e.created_at) filter (where e.kind = 'submitted')
      into v_dates, v_returned, v_submitted
      from public.purchase_events e
     where e.purchase_id = r.id;

    v_current := case
        when r.status in ('submitted', 'sourcing', 'awaiting_approval') then 'submitted'
        when r.status = 'approved' then 'approved'
        when r.status = 'ordered' then 'ordered'
        when r.status in ('received', 'amount_review', 'matched') then 'delivered'
        when r.status = 'paid' then 'done'
        -- Off the path: the last milestone it reached before leaving.
        when v_dates ->> 'delivered' is not null then 'delivered'
        when v_dates ->> 'ordered' is not null then 'ordered'
        when v_dates ->> 'approved' is not null then 'approved'
        when v_dates ->> 'submitted' is not null and r.status <> 'draft' then 'submitted'
    end;

    if r.status = 'draft' and v_returned is not null and v_returned >= coalesce(v_submitted, v_returned) then
        v_outcome := 'returned';
        select e.note into v_note from public.purchase_events e
         where e.purchase_id = r.id and e.kind = 'returned' order by e.seq desc limit 1;
    elsif r.status = 'cancelled' then
        if exists (select 1 from public.purchase_events e
                    where e.purchase_id = r.id and e.kind in ('declined', 'petty_cash')) then
            v_outcome := 'declined';
        elsif exists (select 1 from public.purchase_events e where e.purchase_id = r.id and e.kind = 'rejected') then
            v_outcome := 'not_approved';
        else
            v_outcome := 'cancelled';
        end if;
        v_note := r.cancel_reason;
    end if;

    return jsonb_build_object('current', v_current, 'outcome', v_outcome, 'note', v_note, 'dates', v_dates,
                              'outcome_at', case when v_outcome = 'returned' then v_returned
                                                 when v_outcome is not null then r.updated_at end);
end;
$$;

-- One purchase as one view sees it. `can` and `attachable` are that view's;
-- `views` lists every page the caller may open for it.
create or replace function public.purchases_serialise(p_id uuid, p_shape text, p_with_events boolean)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
    r public.purchases;
    v public.vendors;
    fr public.finance_requests;
    v_full boolean := p_shape = 'full';
    v_req boolean := p_shape = 'requester';
    v_milestone jsonb;
    v_out jsonb;
begin
    select * into r from public.purchases where id = p_id;
    if not found or p_shape is null then
        return null;
    end if;
    select * into v from public.vendors where id = r.vendor_id;
    v_milestone := public.purchases_milestone(r);

    v_out := jsonb_build_object(
        'id', r.id,
        'reference', r.reference,
        'order_number', r.order_number,
        'title', r.title,
        'status', r.status,
        'needed_by', r.needed_by,
        'urgent', r.urgent,
        'requester', jsonb_build_object('id', r.requester_id, 'name', public.purchases_user_name(r.requester_id)),
        'milestone', v_milestone,
        'created_at', r.created_at,
        'updated_at', r.updated_at,
        'shape', p_shape,
        'views', to_jsonb(public.purchases_views(r)),
        'can', to_jsonb(public.purchases_can(r, p_shape)),
        'attachable', to_jsonb(public.purchases_doc_kinds(r, p_shape)),
        'documents', coalesce((
            select jsonb_agg(jsonb_build_object(
                       'id', d.id, 'kind', d.kind, 'filename', d.filename, 'content_type', d.content_type,
                       'byte_size', d.byte_size, 'uploaded_by_name', d.uploaded_by_name,
                       'created_at', d.created_at,
                       'can_delete', d.uploaded_by = auth.uid() and r.status in ('draft', 'submitted', 'sourcing'))
                   order by d.created_at, d.id)
              from public.purchase_documents d
             where d.purchase_id = r.id
               and (v_full
                    or (v_req and d.uploaded_by = r.requester_id)
                    or (p_shape = 'checker' and d.kind in ('delivery_photo', 'delivery_note')))), '[]'::jsonb)
    );

    -- What the requester asked for: they and finance read it.
    if v_full or v_req then
        v_out := v_out || jsonb_build_object(
            'purpose', r.purpose,
            'submitted_at', r.submitted_at,
            'items', coalesce((
                select jsonb_agg(jsonb_build_object('id', i.id, 'description', i.description,
                                                    'quantity', i.quantity, 'note', i.note)
                                 order by i.sort_order, i.id)
                  from public.purchase_request_items i where i.purchase_id = r.id), '[]'::jsonb),
            'urgent_detail', case when not r.urgent then null
                                  when v_req then jsonb_build_object(
                                      'channel', r.urgent_channel, 'approved_at', r.urgent_approved_at,
                                      'note', r.urgent_note)
                                  else jsonb_build_object(
                                      'channel', r.urgent_channel, 'approved_at', r.urgent_approved_at,
                                      'note', r.urgent_note, 'amount', r.urgent_amount,
                                      'confirmed_at', r.urgent_confirmed_at,
                                      'confirmed_by_name', public.purchases_user_name(r.urgent_confirmed_by)) end);
    end if;

    -- The purchase itself: finance and the checker.
    if not v_req then
        v_out := v_out || jsonb_build_object(
            'checker', case when r.checker_id is null then null
                            else jsonb_build_object('id', r.checker_id, 'name', public.purchases_user_name(r.checker_id)) end,
            'vendor', case when v.id is null then null
                           when v_full then jsonb_build_object(
                               'id', v.id, 'name', v.name, 'npwp', v.npwp, 'is_pkp', v.is_pkp, 'phone', v.phone,
                               'bank_name', v.bank_name, 'bank_account_number', v.bank_account_number,
                               'bank_account_holder', v.bank_account_holder, 'is_active', v.is_active)
                           else jsonb_build_object('name', v.name) end,
            'ordered_at', r.ordered_at,
            'grn_at', r.grn_at,
            'grn_note', r.grn_note,
            'lines', coalesce((
                select jsonb_agg(
                           jsonb_build_object(
                               'id', l.id, 'line_type', l.line_type, 'description', l.description,
                               'specification', l.specification,
                               'quantity', l.quantity, 'unit', l.unit,
                               'asset_category', case when c.id is null then null
                                                      else jsonb_build_object('id', c.id, 'code', c.code, 'name', c.name) end,
                               'qty_received', l.qty_received, 'condition_note', l.condition_note)
                           || case when v_full then jsonb_build_object(
                                  'unit_price', l.unit_price,
                                  'line_total', round(l.quantity * l.unit_price, 2),
                                  'client_ref', l.client_ref,
                                  'client_po', case when po.id is null then null
                                                    else jsonb_build_object('id', po.id, 'po_number', po.po_number,
                                                                            'client_name', po.client_name) end,
                                  'assets_registered', (select count(*)::int from public.assets a
                                                         where a.purchase_line_id = l.id))
                              else '{}'::jsonb end
                           order by l.sort_order, l.id)
                  from public.purchase_lines l
                  left join public.asset_categories c on c.id = l.asset_category_id
                  left join public.purchase_orders po on po.id = l.client_po_id
                 where l.purchase_id = r.id), '[]'::jsonb));
    end if;

    if v_full then
        select * into fr from public.finance_requests where id = r.finance_request_id;
        v_out := v_out || jsonb_build_object(
            'cost_code', r.cost_code,
            'budget_confirmed', r.budget_confirmed,
            'budget_exception_note', r.budget_exception_note,
            'estimated_total', r.estimated_total,
            'approval_amount', r.approval_amount,
            'approved_amount', r.approved_amount,
            'tier', r.tier,
            'route_value', r.route_value,
            'related_party', r.related_party,
            'related_party_note', r.related_party_note,
            'sole_source', r.sole_source,
            'sole_source_note', r.sole_source_note,
            'shareholders_informed_on', r.shareholders_informed_on,
            'late_entry', r.late_entry,
            'self_approved', r.self_approved,
            'registered_at', r.registered_at,
            'sent_for_approval_at', r.sent_for_approval_at,
            'approved_at', r.approved_at,
            'approved_by_name', public.purchases_user_name(r.approved_by),
            'invoice', case when r.invoice_total is null then null else jsonb_build_object(
                'number', r.invoice_number, 'date', r.invoice_date, 'total', r.invoice_total,
                'ppn', r.ppn_amount, 'pph', r.pph_amount,
                'net_payable', r.invoice_total - coalesce(r.pph_amount, 0)) end,
            'amount_review_amount', r.amount_review_amount,
            'matched_at', r.matched_at,
            'finance_request', case when fr.id is null then null
                                    else jsonb_build_object('id', fr.id, 'reference', fr.reference,
                                                            'status', fr.status) end,
            'paid_on', r.paid_on,
            'cancel_reason', r.cancel_reason,
            'cancelled_at', r.cancelled_at,
            'route', public.purchases_route(r),
            'missing', case when r.status = 'sourcing' then to_jsonb(public.purchases_missing(r))
                            else '[]'::jsonb end);
    end if;

    -- History: everything for finance; the delivery steps for the checker; for
    -- the requester, only the milestones and the outcome, with no actor.
    v_out := v_out || jsonb_build_object('events', case
        when not p_with_events then '[]'::jsonb
        when v_req then coalesce((
            select jsonb_agg(jsonb_build_object('kind', m.kind, 'created_at', m.at, 'note', m.note) order by m.at, m.ord)
              from (select k.kind, (v_milestone -> 'dates' ->> k.kind)::timestamptz as at, null::text as note, k.ord
                      from (values ('submitted', 1), ('approved', 2), ('ordered', 3), ('delivered', 4), ('done', 5))
                           as k(kind, ord)
                     where v_milestone -> 'dates' ->> k.kind is not null
                    union all
                    select v_milestone ->> 'outcome', (v_milestone ->> 'outcome_at')::timestamptz,
                           v_milestone ->> 'note', 6
                     where v_milestone ->> 'outcome' is not null) m), '[]'::jsonb)
        else coalesce((
            select jsonb_agg(jsonb_build_object(
                       'id', e.id, 'kind', e.kind, 'actor_name', e.actor_name,
                       'from_status', e.from_status, 'to_status', e.to_status,
                       'note', e.note,
                       'detail', case when v_full then e.detail end,
                       'created_at', e.created_at) order by e.seq)
              from public.purchase_events e
             where e.purchase_id = r.id
               and (v_full
                    or e.kind in ('ordered', 'checker_changed', 'grn_accepted', 'delivery_rejected')
                    or (e.kind = 'document_added' and e.detail ->> 'kind' in ('delivery_photo', 'delivery_note')))
        ), '[]'::jsonb) end);

    return v_out;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Reads.
-- ---------------------------------------------------------------------------

-- One purchase, in the view the page asks for. Not holding it is "not found".
drop function if exists public.purchases_get(uuid);
create or replace function public.purchases_get(p_id uuid, p_view text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
    r public.purchases;
    v_view text;
begin
    perform public.purchases_require_auth();
    select * into r from public.purchases where id = p_id;
    v_view := case when r.id is null then null else public.purchases_view(r, p_view) end;
    if v_view is null then
        raise exception 'Not found' using errcode = 'PT404';
    end if;
    return public.purchases_serialise(r.id, v_view, true);
end;
$$;

-- My requests: the requester's copy, whatever the caller's role.
create or replace function public.purchases_mine()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
    perform public.purchases_require_auth();
    return jsonb_build_object(
        'items', coalesce((select jsonb_agg(public.purchases_serialise(p.id, 'requester', false)
                                            order by p.created_at desc, p.id)
                             from public.purchases p where p.requester_id = auth.uid()), '[]'::jsonb),
        'role', public.purchases_role(),
        'is_full_viewer', public.purchases_is_full_viewer());
end;
$$;

-- To check: the checker's copy, without prices, whatever the caller's role.
create or replace function public.purchases_to_check()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
    perform public.purchases_require_auth();
    return jsonb_build_object(
        'items', coalesce((select jsonb_agg(public.purchases_serialise(p.id, 'checker', false)
                                            order by (p.status = 'ordered') desc, p.ordered_at desc, p.id)
                             from public.purchases p
                            where p.checker_id = auth.uid()
                              and p.status in ('ordered', 'received', 'amount_review', 'matched', 'paid')),
                          '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. The requester: each function returns the requester's copy.
-- ---------------------------------------------------------------------------

create or replace function public.purchases_create(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_id uuid;
begin
    perform public.purchases_require_auth();
    if not exists (select 1 from public.users u where u.id = auth.uid() and u.is_active) then
        raise exception 'Not found' using errcode = 'PT404';
    end if;
    p := coalesce(p, '{}'::jsonb);
    insert into public.purchases (title, requester_id, status)
    values ('(pending)', auth.uid(), 'draft')
    returning id into v_id;
    perform public.purchases_apply_request(v_id, p);
    perform public.purchases_event(v_id, 'created', null, 'draft');
    return public.purchases_serialise(v_id, 'requester', true);
end;
$$;

create or replace function public.purchases_update(p_id uuid, p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    r public.purchases := public.purchases_load_own_draft(p_id);
begin
    perform public.purchases_apply_request(r.id, coalesce(p, '{}'::jsonb));
    return public.purchases_serialise(r.id, 'requester', true);
end;
$$;

create or replace function public.purchases_submit(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    r public.purchases := public.purchases_load_own_draft(p_id);
    v_late boolean := false;
begin
    if not exists (select 1 from public.purchase_request_items where purchase_id = r.id) then
        raise exception 'items: add at least one item' using errcode = 'PT422';
    end if;
    if r.urgent then
        if r.urgent_channel is null then
            raise exception 'urgent_channel: say how the approver approved it' using errcode = 'PT422';
        end if;
        if r.urgent_approved_at is null then
            raise exception 'urgent_approved_at: say when the approver approved it' using errcode = 'PT422';
        end if;
        if r.urgent_approved_at > now() + interval '5 minutes' then
            raise exception 'urgent_approved_at: can''t be in the future' using errcode = 'PT422';
        end if;
        if r.urgent_channel = 'whatsapp' and public.purchases_doc_count(r.id, 'approval_evidence') = 0 then
            raise exception 'urgent: attach the WhatsApp screenshot of the approval' using errcode = 'PT422';
        end if;
        if r.urgent_channel = 'phone' and coalesce(btrim(r.urgent_note), '') = '' then
            raise exception 'urgent_note: write a note of the call' using errcode = 'PT422';
        end if;
        v_late := now() - r.urgent_approved_at > interval '24 hours';
    end if;
    update public.purchases
       set status = 'submitted', submitted_at = now(), late_entry = v_late, updated_at = now()
     where id = r.id;
    perform public.purchases_event(r.id, 'submitted', 'draft', 'submitted', null,
        case when v_late then jsonb_build_object('late_entry', true) end);
    perform public.purchases_settle(r.id, array['purchase_returned'], 'resubmitted');
    perform public.purchases_notify(public.notifications_role_users('finance'), 'purchase_submitted', 'action', r.id,
        case when r.urgent then 'Urgent purchase request: ' else 'Purchase request: ' end || r.title,
        public.purchases_actor_name() || ' has asked for something. Register it, return it, or decline it.');
    return public.purchases_serialise(r.id, 'requester', true);
end;
$$;

-- The requester cancels their own draft or submitted request. Finance cancels
-- a registered purchase, with a reason; a submitted one it declines instead.
create or replace function public.purchases_cancel(p_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    r public.purchases;
    v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
    v_own boolean;
begin
    perform public.purchases_require_auth();
    r := public.purchases_load(p_id);
    if public.purchases_shape(r) is null then
        raise exception 'Not found' using errcode = 'PT404';
    end if;
    v_own := r.requester_id = auth.uid() and r.status in ('draft', 'submitted');
    if not v_own then
        if public.purchases_role() <> 'finance' then
            if r.requester_id = auth.uid() then
                perform public.purchases_require_status(r, array['draft', 'submitted'], 'cancelled');
            end if;
            raise exception 'Only finance cancels a purchase once it is registered.' using errcode = 'PT403';
        end if;
        if r.status = 'submitted' then
            raise exception 'A submitted request is declined, not cancelled.' using errcode = 'PT409';
        end if;
        perform public.purchases_require_status(r,
            array['sourcing', 'awaiting_approval', 'approved', 'ordered'], 'cancelled');
        if v_reason is null then
            raise exception 'reason: say why it is cancelled' using errcode = 'PT422';
        end if;
    end if;
    update public.purchases
       set status = 'cancelled', cancel_reason = v_reason, cancelled_at = now(), updated_at = now()
     where id = r.id;
    perform public.purchases_event(r.id, 'cancelled', r.status, 'cancelled', v_reason);
    perform public.purchases_settle(r.id, array['purchase_submitted', 'purchase_approval_needed',
        'purchase_check_needed', 'purchase_urgent_confirm', 'purchase_returned'], 'cancelled');
    perform public.purchases_notify_requester(r.id, 'purchase_closed', 'danger',
        'Cancelled: ' || r.title, 'Your purchase request has been cancelled.', v_reason);
    perform public.log_activity('PURCHASE_CANCELLED',
        'Cancelled ' || coalesce(r.reference, 'a request') || ': ' || r.title, r.id, null);
    return public.purchases_serialise(r.id, case when v_own then 'requester' else 'full' end, true);
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Finance declines a submitted request that doesn't belong in this flow,
--    for example one small enough for petty cash. Final.
-- ---------------------------------------------------------------------------

create or replace function public.purchases_decline(p_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    r public.purchases := public.purchases_load_finance(p_id, array['submitted'], 'declined');
    v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
    if v_reason is null then
        raise exception 'reason: say why it is declined' using errcode = 'PT422';
    end if;
    update public.purchases
       set status = 'cancelled', cancel_reason = v_reason, cancelled_at = now(), updated_at = now()
     where id = r.id;
    perform public.purchases_event(r.id, 'declined', 'submitted', 'cancelled', v_reason);
    perform public.purchases_settle(r.id, array['purchase_submitted'], 'declined');
    perform public.purchases_notify_requester(r.id, 'purchase_closed', 'danger',
        'Declined: ' || r.title, 'Finance has declined your request.', v_reason);
    perform public.log_activity('PURCHASE_DECLINED', 'Declined a request: ' || r.title, r.id, null);
    return public.purchases_get(r.id, 'full');
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. The checker: the goods received note returns the checker's copy.
--    Otherwise as in 20261017000100.
-- ---------------------------------------------------------------------------

create or replace function public.purchases_receive(p_id uuid, p_lines jsonb, p_matches boolean, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    r public.purchases;
    v_note text := nullif(btrim(coalesce(p_note, '')), '');
    v_line jsonb;
    l public.purchase_lines;
    v_qty numeric;
    v_assets int;
begin
    perform public.purchases_require_auth();
    r := public.purchases_load(p_id);
    if r.checker_id is distinct from auth.uid() or r.status not in ('ordered', 'received', 'amount_review', 'matched', 'paid') then
        raise exception 'Not found' using errcode = 'PT404';
    end if;
    perform public.purchases_require_status(r, array['ordered'], 'received');
    if p_matches is null then
        raise exception 'matches: say whether the delivery matches the order' using errcode = 'PT422';
    end if;
    if not exists (select 1 from public.purchase_documents d
                    where d.purchase_id = r.id and d.kind = 'delivery_photo'
                      and d.uploaded_by = auth.uid() and d.created_at >= r.delivery_round_at) then
        raise exception 'photo: attach at least one photo of the delivery' using errcode = 'PT422';
    end if;

    if not p_matches then
        if v_note is null then
            raise exception 'note: say what is wrong with the delivery' using errcode = 'PT422';
        end if;
        update public.purchase_lines set qty_received = null, condition_note = null where purchase_id = r.id;
        update public.purchases set delivery_round_at = clock_timestamp(), updated_at = now() where id = r.id;
        perform public.purchases_event(r.id, 'delivery_rejected', 'ordered', 'ordered', v_note);
        perform public.purchases_notify(
            array_cat(public.notifications_role_users('executive'), public.notifications_role_users('finance')),
            'purchase_delivery_rejected', 'danger', r.id, 'Delivery rejected: ' || r.title,
            public.purchases_actor_name() || ' has rejected the delivery for ' || r.order_number
                || '. It goes back to the vendor for redelivery.', v_note, public.purchases_actor_name());
        return public.purchases_serialise(r.id, 'checker', true);
    end if;

    if p_lines is null or jsonb_typeof(p_lines) <> 'array' then
        raise exception 'lines: give the quantity received for each line' using errcode = 'PT422';
    end if;
    update public.purchase_lines set qty_received = 0, condition_note = null where purchase_id = r.id;
    for v_line in select * from jsonb_array_elements(p_lines) loop
        select * into l from public.purchase_lines
         where id = public.purchases_field_uuid(v_line, 'line_id') and purchase_id = r.id;
        if l.id is null then
            raise exception 'lines: unknown line' using errcode = 'PT422';
        end if;
        v_qty := public.assets_field_numeric(v_line, 'qty_received');
        if v_qty is null or v_qty > l.quantity then
            raise exception 'lines[%].qty_received: between 0 and %', l.sort_order, l.quantity using errcode = 'PT422';
        end if;
        if l.line_type = 'asset' and v_qty <> trunc(v_qty) then
            raise exception 'lines[%].qty_received: assets are counted in whole items', l.sort_order using errcode = 'PT422';
        end if;
        update public.purchase_lines
           set qty_received = v_qty, condition_note = public.assets_field_text(v_line, 'condition', 1000)
         where id = l.id;
    end loop;
    update public.purchases
       set status = 'received', grn_at = now(), grn_by = auth.uid(), grn_note = v_note, updated_at = now()
     where id = r.id;
    perform public.purchases_event(r.id, 'grn_accepted', 'ordered', 'received', v_note,
        (select jsonb_agg(jsonb_build_object('line', l2.description, 'ordered', l2.quantity,
                                             'received', l2.qty_received) order by l2.sort_order)
           from public.purchase_lines l2 where l2.purchase_id = r.id));
    perform public.purchases_settle(r.id, array['purchase_check_needed'], 'received');
    perform public.purchases_notify_requester(r.id, 'purchase_progress', 'success',
        'Delivered: ' || r.title, 'What you asked for has arrived and been checked in.');
    perform public.purchases_notify(public.notifications_role_users('finance'), 'purchase_match_needed', 'action', r.id,
        'Match the invoice: ' || r.title,
        'The goods for ' || r.order_number || ' have been received. Match the PO, the GRN and the invoice.');
    select count(*)::int into v_assets from public.purchase_lines
     where purchase_id = r.id and line_type = 'asset' and qty_received > 0;
    if v_assets > 0 then
        perform public.purchases_notify(public.notifications_it_support_users(), 'purchase_assets_to_register',
            'action', r.id, 'Register bought assets: ' || r.title,
            'Assets bought on ' || r.order_number || ' have arrived. Register them in the asset register.',
            null, null, '/equipment?tab=awaiting', 'Open the awaiting list');
    end if;
    return public.purchases_serialise(r.id, 'checker', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- 9. Documents: attached from a page, as that page's view allows.
-- ---------------------------------------------------------------------------

drop function if exists public.purchases_document_add(uuid, text, text, text, integer, text);
create or replace function public.purchases_document_add(
    p_purchase_id uuid,
    p_kind text,
    p_filename text,
    p_content_type text,
    p_byte_size integer,
    p_storage_path text,
    p_view text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    r public.purchases;
    v_view text;
    v_ext text;
    v_name text;
begin
    perform public.purchases_require_auth();
    r := public.purchases_load(p_purchase_id);
    v_view := public.purchases_view(r, p_view);
    if v_view is null then
        raise exception 'Not found' using errcode = 'PT404';
    end if;
    if p_kind is null or not (p_kind = any (public.purchases_doc_kinds(r, v_view))) then
        raise exception 'You can''t attach a % to % now.', replace(coalesce(p_kind, 'document'), '_', ' '),
            public.purchases_label(r) using errcode = 'PT403';
    end if;
    v_ext := case p_content_type
        when 'application/pdf' then '.pdf'
        when 'image/jpeg' then '.jpg'
        when 'image/png' then '.png'
        when 'image/webp' then '.webp'
        when 'application/msword' then '.doc'
        when 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' then '.docx'
        when 'application/vnd.ms-excel' then '.xls'
        when 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' then '.xlsx'
    end;
    if v_ext is null then
        raise exception 'Upload a PDF, an image, or a Word or Excel document.' using errcode = 'PT415';
    end if;
    if coalesce(p_byte_size, 0) <= 0 then
        raise exception 'That file is empty.' using errcode = 'PT400';
    end if;
    if p_byte_size > 10 * 1024 * 1024 then
        raise exception 'That file is % MB. The limit is 10 MB.', p_byte_size / 1024 / 1024 using errcode = 'PT413';
    end if;
    if p_storage_path is null or p_storage_path = '' or split_part(p_storage_path, '/', 1) <> r.id::text then
        raise exception 'The file was not stored.' using errcode = 'PT422';
    end if;
    v_name := left(coalesce(nullif(btrim(p_filename), ''), 'document' || v_ext), 255);
    insert into public.purchase_documents (purchase_id, kind, filename, content_type, byte_size, storage_path,
                                           uploaded_by, uploaded_by_name, created_at)
    values (r.id, p_kind, v_name, p_content_type, p_byte_size, p_storage_path, auth.uid(),
            left(public.purchases_actor_name(), 160), clock_timestamp());
    perform public.purchases_event(r.id, 'document_added', r.status, r.status, null,
        jsonb_build_object('kind', p_kind, 'filename', v_name));
    return public.purchases_serialise(r.id, v_view, true);
end;
$$;

-- A file is readable when any view the caller holds shows it.
create or replace function public.purchases_document_get(p_purchase_id uuid, p_document_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
    r public.purchases;
    d public.purchase_documents;
    v_views text[];
begin
    perform public.purchases_require_auth();
    select * into r from public.purchases where id = p_purchase_id;
    v_views := case when r.id is null then '{}'::text[] else public.purchases_views(r) end;
    select * into d from public.purchase_documents where id = p_document_id and purchase_id = p_purchase_id;
    if d.id is null or not (
           'full' = any (v_views)
        or ('requester' = any (v_views) and d.uploaded_by is not distinct from r.requester_id)
        or ('checker' = any (v_views) and d.kind in ('delivery_photo', 'delivery_note'))) then
        raise exception 'Not found' using errcode = 'PT404';
    end if;
    return jsonb_build_object('id', d.id, 'filename', d.filename, 'content_type', d.content_type,
                              'byte_size', d.byte_size, 'storage_path', d.storage_path);
end;
$$;

-- By whoever added it, while the purchase is still being put together.
-- Returns { purchase, storage_path }; the route removes the object.
drop function if exists public.purchases_document_delete(uuid, uuid);
create or replace function public.purchases_document_delete(
    p_purchase_id uuid,
    p_document_id uuid,
    p_view text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    r public.purchases;
    d public.purchase_documents;
    v_view text;
begin
    perform public.purchases_require_auth();
    r := public.purchases_load(p_purchase_id);
    v_view := public.purchases_view(r, p_view);
    select * into d from public.purchase_documents where id = p_document_id and purchase_id = r.id;
    if d.id is null or v_view is null then
        raise exception 'Not found' using errcode = 'PT404';
    end if;
    if d.uploaded_by is distinct from auth.uid() then
        raise exception 'Only the person who added a document can remove it.' using errcode = 'PT403';
    end if;
    if r.status not in ('draft', 'submitted', 'sourcing') then
        raise exception 'Documents are kept once % has gone for approval.', public.purchases_label(r)
            using errcode = 'PT409';
    end if;
    delete from public.purchase_documents where id = d.id;
    perform public.purchases_event(r.id, 'document_removed', r.status, r.status, null,
        jsonb_build_object('kind', d.kind, 'filename', d.filename));
    return jsonb_build_object('purchase', public.purchases_serialise(r.id, v_view, true),
                              'storage_path', d.storage_path);
end;
$$;

create or replace function public.purchases_storage_can_read(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
    r public.purchases := public.purchases_storage_purchase(p_name);
    v_views text[];
begin
    if r.id is null then
        return false;
    end if;
    v_views := public.purchases_views(r);
    return exists (select 1 from public.purchase_documents d
                    where d.storage_path = p_name
                      and ('full' = any (v_views)
                           or ('requester' = any (v_views) and d.uploaded_by = r.requester_id)
                           or ('checker' = any (v_views) and d.kind in ('delivery_photo', 'delivery_note'))));
end;
$$;

-- ---------------------------------------------------------------------------
-- 10. Grants.
-- ---------------------------------------------------------------------------

do $$
declare
    f text;
begin
    -- Helpers: no client calls them.
    foreach f in array array[
        'public.purchases_views(public.purchases)',
        'public.purchases_view(public.purchases, text)',
        'public.purchases_can(public.purchases, text)',
        'public.purchases_doc_kinds(public.purchases, text)',
        'public.purchases_doc_kinds(public.purchases)',
        'public.purchases_milestone(public.purchases)',
        'public.purchases_serialise(uuid, text, boolean)',
        'public.purchases_notify(uuid[], text, text, uuid, text, text, text, text, text, text)',
        'public.purchases_notify_requester(uuid, text, text, text, text, text)'
    ] loop
        execute 'revoke all on function ' || f || ' from public';
        execute 'revoke all on function ' || f || ' from anon, authenticated';
    end loop;

    -- The storage policy calls this as the signed-in user.
    execute 'revoke all on function public.purchases_storage_can_read(text) from public';
    execute 'revoke all on function public.purchases_storage_can_read(text) from anon';
    execute 'grant execute on function public.purchases_storage_can_read(text) to authenticated';

    -- What the pages call.
    foreach f in array array[
        'public.purchases_get(uuid, text)',
        'public.purchases_mine()',
        'public.purchases_to_check()',
        'public.purchases_create(jsonb)',
        'public.purchases_update(uuid, jsonb)',
        'public.purchases_submit(uuid)',
        'public.purchases_cancel(uuid, text)',
        'public.purchases_decline(uuid, text)',
        'public.purchases_receive(uuid, jsonb, boolean, text)',
        'public.purchases_document_add(uuid, text, text, text, integer, text, text)',
        'public.purchases_document_get(uuid, uuid)',
        'public.purchases_document_delete(uuid, uuid, text)'
    ] loop
        execute 'revoke all on function ' || f || ' from public';
        execute 'revoke all on function ' || f || ' from anon';
        execute 'grant execute on function ' || f || ' to authenticated';
    end loop;
end
$$;

commit;
