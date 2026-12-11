// Annual leave below zero: the request goes through, and the form, the queue,
// the panel and the roster's proposals all show what it would leave.
import { readFileSync } from "node:fs";

export default async ({ db, step, tx, people }) => {
    const { DIRECTOR } = people;
    const id = (p, n) => `${p}000000-0000-0000-0000-00000000000${n}`;
    const U = { LEAD: id("6c", 1), STAFF: id("6c", 2), CREW: id("6c", 3), FOUNDER: id("6c", 4), OTHER: id("6c", 5) };
    const E = { LEAD: id("6d", 1), STAFF: id("6d", 2), CREW: id("6d", 3), FOUNDER: id("6d", 4), OTHER: id("6d", 5) };
    const JUN = id("6e", 1); // June 2031, published. 2 June is a Monday.

    const authRow = (uid, name) => `('00000000-0000-0000-0000-000000000000','${uid}',
        'authenticated','authenticated','ng-${name.toLowerCase()}@dtgeotech.com','x', now(),
        '{"provider":"email","providers":["email"]}'::jsonb,
        '{"full_name":"Ng ${name}"}'::jsonb, now(), now(), '', '', '', '')`;
    // Everybody joined 1 January 2031, so 12 days by 31 December; the opening
    // balance brings Staff and Crew down to 1.
    const row = (key, name, opening, pattern, mgr, founder) => `('${E[key]}','NG-${name}','Ng','${name}',
        'ng-${name.toLowerCase()}@dtgeotech.com','Ops','Engineer','2031-01-01',${opening},'${U[key]}',
        ${mgr ? `'${E.LEAD}'` : "null"},'${pattern}',${founder},${!founder})`;
    await db.exec(`
        insert into auth.users (
            instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
            raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
            confirmation_token, recovery_token, email_change_token_new, email_change
        ) values ${authRow(U.LEAD, "Lead")}, ${authRow(U.STAFF, "Staff")}, ${authRow(U.CREW, "Crew")},
                 ${authRow(U.FOUNDER, "Founder")}, ${authRow(U.OTHER, "Other")};
        insert into public.employees (id, employee_id, first_name, last_name, email, department, position,
                                      date_of_joining, annual_leave_opening_balance, user_id, manager_id,
                                      work_pattern, is_management_role, kpi_review_required) values
            ${row("LEAD", "Lead", 0, "office_day", false, false)},
            ${row("STAFF", "Staff", -11, "office_day", true, false)},
            ${row("CREW", "Crew", -11, "roster", true, false)},
            ${row("FOUNDER", "Founder", 0, "office_day", false, true)},
            ${row("OTHER", "Other", 0, "office_day", false, false)};
        insert into public.work_schedules (id, name, start_date, end_date, status)
        values ('${JUN}','June 2031','2031-06-01','2031-06-30','published');
    `);

    const eq = (got, want, what) => {
        if (JSON.stringify(got) !== JSON.stringify(want))
            throw new Error(`${what}: ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`);
    };
    const refused = async (fn, code) => {
        try { await fn(); } catch (e) {
            if (e.code !== code) throw new Error(`code ${e.code}: ${e.message}`);
            return;
        }
        throw new Error("expected a raise");
    };
    const form = async (uid, a, b) =>
        (await tx(uid, `select public.leaves_working_days($1::date, $2::date) j`, [a, b])).rows[0].j;
    const submit = async (uid, a, b, type = "annual") =>
        (await tx(uid, `select public.submit_leave_request($1::jsonb) j`,
            [JSON.stringify({ leave_type: type, start_date: a, end_date: b })])).rows[0].j;
    const queued = async (uid, rid) =>
        (await tx(uid, `select public.leaves_pending_approvals(1, 100) j`)).rows[0].j.items.find((x) => x.id === rid);
    const panel = async (uid, rid) =>
        (await tx(uid, `select public.leaves_request_balance($1::uuid) j`, [rid])).rows[0].j;
    const approve = (uid, rid) => tx(uid, `select public.approve_leave_request($1::uuid, null)`, [rid]);
    const cancel = (uid, rid) => tx(uid, `select public.cancel_leave_request($1::uuid)`, [rid]);
    const remaining = async (emp, at = "2031-12-31") =>
        Number((await db.query(`select remaining from public.leaves_annual_position($1::uuid, $2::date)`, [emp, at])).rows[0].remaining);
    const cell = (emp, date, code) => db.query(
        `insert into public.shift_assignments (id, schedule_id, employee_id, date, shift_code)
         values (gen_random_uuid(), '${JUN}', $1, $2, $3)`, [emp, date, code]);
    const clear = () => db.query(`delete from public.shift_assignments where schedule_id = '${JUN}'`);

    await step("a request below zero: form, queue and panel agree, and the manager approves it", async () => {
        eq(await form(U.STAFF, "2031-06-02", "2031-06-04"),
            { days: 3, annual_after: -2, annual_after_at: "2031-12-31" }, "form");
        const req = await submit(U.STAFF, "2031-06-02", "2031-06-04");
        eq(req.status, "pending", "status");
        const q = await queued(U.LEAD, req.id);
        eq([q.annual_after, q.annual_after_at], [-2, "2031-12-31"], "queue");
        const want = { annual_after: -2, annual_after_at: "2031-12-31" };
        eq(await panel(U.LEAD, req.id), want, "panel, approver");
        eq(await panel(U.STAFF, req.id), want, "panel, employee");
        await approve(U.LEAD, req.id);
        eq(await remaining(E.STAFF), -2, "balance after");
        eq(await panel(U.LEAD, req.id), { annual_after: null, annual_after_at: null }, "panel, decided");
        await cancel(U.STAFF, req.id);
        eq(await remaining(E.STAFF), 1, "balance after cancelling");
    });

    await step("approving one of two pending requests lowers what the other leaves", async () => {
        const a = await submit(U.STAFF, "2031-06-02", "2031-06-04");
        const b = await submit(U.STAFF, "2031-06-09", "2031-06-11");
        eq((await queued(U.LEAD, b.id)).annual_after, -2, "before");
        await approve(U.LEAD, a.id);
        eq((await queued(U.LEAD, b.id)).annual_after, -5, "after");
        await cancel(U.STAFF, a.id);
        await cancel(U.STAFF, b.id);
    });

    await step("a day already AL is not taken twice, a Break costs nothing", async () => {
        // Crew, Mon 2 to Fri 6: DS, AL (planned), B, then no cells.
        await cell(E.CREW, "2031-06-02", "DS");
        await cell(E.CREW, "2031-06-03", "AL");
        await cell(E.CREW, "2031-06-04", "B");
        eq(await remaining(E.CREW), 0, "with the planned day");
        eq((await form(U.CREW, "2031-06-02", "2031-06-06")).annual_after, -3, "form");
        const req = await submit(U.CREW, "2031-06-02", "2031-06-06");
        await approve(U.LEAD, req.id);
        eq(await remaining(E.CREW), -3, "the figure came true");
        await cancel(U.CREW, req.id);
        await clear();
    });

    await step("leave next year, and leave across the new year", async () => {
        // 1 day left in 2031 and 12 more accrued in 2032. 5 January 2032 is a Monday.
        eq(await form(U.STAFF, "2032-01-05", "2032-01-06"),
            { days: 2, annual_after: 11, annual_after_at: "2032-12-31" }, "next year");
        // Wed 31 December to Fri 2 January, charged in full against 2031.
        const x = await form(U.STAFF, "2031-12-31", "2032-01-02");
        eq([x.annual_after, x.annual_after_at], [1 - x.days, "2031-12-31"], "across");
    });

    await step("no figure for a founder, for other leave or for a stranger", async () => {
        const f = await form(U.FOUNDER, "2031-06-02", "2031-06-04");
        eq([f.days, f.annual_after, f.annual_after_at], [3, null, null], "founder");
        const sick = await submit(U.STAFF, "2031-06-16", "2031-06-17", "sick");
        eq("annual_after" in (await queued(U.LEAD, sick.id)), false, "sick, queue");
        eq((await panel(U.LEAD, sick.id)).annual_after, null, "sick, panel");
        await cancel(U.STAFF, sick.id);
        const req = await submit(U.STAFF, "2031-06-02", "2031-06-02");
        await refused(() => panel(U.OTHER, req.id), "PT403");
        for (const sql of [`public.leaves_annual_after('${E.STAFF}', '2031-06-02', '2031-06-02')`,
                           `public.leaves_annual_after_json('${E.STAFF}', '2031-06-02', '2031-06-02')`,
                           `public.schedules_annual_after('${req.id}')`])
            await refused(() => tx(U.OTHER, `select ${sql}`), "42501");
        await cancel(U.STAFF, req.id);
    });

    const propose = async (uid, items) =>
        (await tx(uid, `select public.propose_shift_changes($1::uuid, $2::jsonb, null) j`,
            [JUN, JSON.stringify(items.map(([e, date, code]) => ({ employee_id: e, date, requested_code: code })))])).rows[0].j;
    const inbox = async (uid, rid) =>
        (await tx(uid, `select public.list_change_requests(null, $1::uuid) j`, [JUN])).rows[0].j.find((r) => r.id === rid);
    const atJune = async (emp) =>
        Number((await db.query(`select balance from public.schedules_leave_and_loading(array[$1::uuid], '2031-06-01', '2031-06-30')`, [emp])).rows[0].balance);

    await step("a proposal shows administrators the balance at the period end, and nobody else", async () => {
        await cell(E.CREW, "2031-06-02", "DS");
        await cell(E.CREW, "2031-06-03", "DS");
        await cell(E.STAFF, "2031-06-02", "D");
        eq(await atJune(E.CREW), -5, "six accrued, less eleven");
        const p = await propose(DIRECTOR, [[E.CREW, "2031-06-02", "AL"], [E.CREW, "2031-06-03", "AL"], [E.STAFF, "2031-06-02", "AL"]]);
        eq((await inbox(DIRECTOR, p.id)).annual_after.map((x) => [x.employee_name, x.balance, x.as_at]),
            [["Ng Crew", -7, "2031-06-30"], ["Ng Staff", -6, "2031-06-30"]], "administrator");
        eq((await inbox(U.CREW, p.id)).annual_after, [], "a colleague on the proposal");
        await tx(DIRECTOR, `select public.review_shift_change($1::uuid, null, null, null)`, [p.id]);
        eq([await atJune(E.CREW), await atJune(E.STAFF)], [-7, -6], "the figures came true");
        eq((await inbox(DIRECTOR, p.id)).annual_after, [], "decided");
    });

    await step("moving an AL day leaves the balance as it is; a proposal without AL shows none", async () => {
        await cell(E.CREW, "2031-06-04", "DS");
        const move = await propose(U.CREW, [[E.CREW, "2031-06-03", "DS"], [E.CREW, "2031-06-04", "AL"]]);
        eq((await inbox(DIRECTOR, move.id)).annual_after[0].balance, -7, "moved");
        const other = await propose(U.STAFF, [[E.STAFF, "2031-06-05", "SL"]]);
        eq((await inbox(DIRECTOR, other.id)).annual_after, [], "no AL");
        await db.query(`delete from public.shift_change_requests where schedule_id = '${JUN}'`);
        await clear();
    });

    await step("a proposal over a day approved leave already charges costs nothing more", async () => {
        const req = await submit(U.STAFF, "2031-06-10", "2031-06-10");
        await approve(U.LEAD, req.id);
        const before = await atJune(E.STAFF);
        const p = await propose(U.STAFF, [[E.STAFF, "2031-06-10", "AL"]]);
        eq((await inbox(DIRECTOR, p.id)).annual_after[0].balance, before, "already charged");
        await tx(DIRECTOR, `select public.review_shift_change($1::uuid, null, null, null)`, [p.id]);
        eq(await atJune(E.STAFF), before, "the figure came true");
    });

    await step("the migration runs again", async () => {
        await db.exec(readFileSync(new URL("../../migrations/20261211000200_negative_annual_leave.sql", import.meta.url), "utf8"));
        eq((await form(U.STAFF, "2031-06-02", "2031-06-02")).days, 1, "still answers");
    });
};
