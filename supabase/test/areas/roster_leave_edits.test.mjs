// Roster edits over approved leave (20261211000100_roster_edits_over_leave.sql):
// the cell decides what annual leave is charged, the check says beforehand what
// an edit will do, the request records the day and the employee is told, other
// leave replaces AL, and the office-day fill writes approved leave.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

export default async ({ db, step, tx, people }) => {
    const { DIRECTOR } = people;

    const U = {
        CREW: "1c000000-0000-0000-0000-000000000001",   // Cakra, rotating crew
        OFFICE: "1c000000-0000-0000-0000-000000000002", // Olla, office days
        OTHER: "1c000000-0000-0000-0000-000000000003",  // Tomi, office days, proposes for others
    };
    const E = {
        CREW: "1ce00000-0000-0000-0000-000000000001",
        OFFICE: "1ce00000-0000-0000-0000-000000000002",
        OTHER: "1ce00000-0000-0000-0000-000000000003",
    };
    const JUN = "1cb00000-0000-0000-0000-000000000001"; // June 2033, published
    // Monday 6 to Friday 10 June 2033 are the days under test.

    const authUser = (id, email, name) => `
        ('00000000-0000-0000-0000-000000000000','${id}','authenticated','authenticated',
         '${email}','x', now(), '{"provider":"email","providers":["email"]}'::jsonb,
         '{"full_name":"${name}"}'::jsonb, now(), now(), '', '', '', '')`;

    await db.exec(`
        insert into auth.users (
            instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
            raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
            confirmation_token, recovery_token, email_change_token_new, email_change
        ) values
        ${authUser(U.CREW, "cakra.re@dtgeotech.com", "Cakra Crew")},
        ${authUser(U.OFFICE, "olla.re@dtgeotech.com", "Olla Office")},
        ${authUser(U.OTHER, "tomi.re@dtgeotech.com", "Tomi Other")};

        insert into public.employees (id, employee_id, first_name, last_name, email, department,
                                      position, date_of_joining, annual_leave_opening_balance,
                                      user_id, work_pattern, is_active, gender) values
          ('${E.CREW}','RE-01','Cakra','Crew','cakra.re@dtgeotech.com','Ops','Engineer','2030-01-01',10,'${U.CREW}','roster',true,'male'),
          ('${E.OFFICE}','RE-02','Olla','Office','olla.re@dtgeotech.com','Ops','Engineer','2030-01-01',10,'${U.OFFICE}','office_day',true,'female'),
          ('${E.OTHER}','RE-03','Tomi','Other','tomi.re@dtgeotech.com','Ops','Engineer','2030-01-01',10,'${U.OTHER}','office_day',true,'male');

        insert into public.work_schedules (id, name, start_date, end_date, status) values
          ('${JUN}','June 2033','2033-06-01','2033-06-30','published');
    `);

    const one = async (sql, params) => (await db.query(sql, params)).rows[0];
    const same = (got, want, what) => {
        const a = JSON.stringify(got), b = JSON.stringify(want);
        if (a !== b) throw new Error(`${what}: got ${a}, expected ${b}`);
    };

    // Both balance functions, which must always agree.
    const taken = async (emp) => {
        const a = (await one(`select taken n, remaining r from public.leaves_annual_position($1, '2033-06-30')`, [emp]));
        const b = (await one(`select balance r from public.schedules_leave_and_loading(array[$1::uuid], '2033-06-01', '2033-06-30')`, [emp]));
        if (Number(a.r) !== Number(b.r)) throw new Error(`the Leave page says ${a.r}, the roster ${b.r}`);
        return a.n;
    };
    const balance = async (emp) =>
        Number((await one(`select balance r from public.schedules_leave_and_loading(array[$1::uuid], '2033-06-01', '2033-06-30')`, [emp])).r);
    const cells = async (emp, from = "2033-06-06", to = "2033-06-10") =>
        (await db.query(`select shift_code from public.shift_assignments
                          where employee_id = $1 and date between $2 and $3 order by date`,
            [emp, from, to])).rows.map((r) => r.shift_code).join(",");
    // The five days, all on `code` (or blank), and no leave.
    const reset = async (emp, code) => {
        await db.query(`delete from public.leave_requests where employee_id = $1`, [emp]);
        await db.query(`delete from public.shift_assignments where employee_id = $1`, [emp]);
        if (code) await db.query(`insert into public.shift_assignments (id, schedule_id, employee_id, date, shift_code)
            select gen_random_uuid(), $1, $2, d::date, $3 from generate_series('2033-06-06'::date, '2033-06-10', interval '1 day') d`,
            [JUN, emp, code]);
    };
    const request = async (emp, type, start, end) =>
        (await one(`insert into public.leave_requests
                        (id, employee_id, leave_type, start_date, end_date, days_requested, status)
                      values (gen_random_uuid(), $1, $2, $3, $4, public.leaves_count_days($1, $3::date, $4::date), 'pending')
                      returning id`, [emp, type, start, end])).id;
    const approve = (id) => tx(DIRECTOR, `select public.approve_leave_request($1::uuid, null)`, [id]);
    const leave = async (emp, type, start, end) => {
        const id = await request(emp, type, start, end);
        await approve(id);
        return id;
    };
    const cancel = (uid, id) => tx(uid, `select public.cancel_leave_request($1::uuid)`, [id]);
    const set = (emp, day, code) =>
        tx(DIRECTOR, `select public.set_schedule_cell($1, $2, $3::date, $4)`, [JUN, emp, day, code]);
    const effect = async (items, uid = DIRECTOR) =>
        (await tx(uid, `select public.schedules_edit_effect($1, $2::jsonb) j`, [JUN, JSON.stringify(items)])).rows[0].j;
    const changed = async (uid, id) =>
        (await tx(uid, `select public.leaves_get($1::uuid) j`, [id])).rows[0].j.changed_days;
    const notes = async (uid) =>
        (await db.query(`select source_id, payload from public.notifications
                          where user_id = $1 and kind = 'leave_day_changed' order by created_at`, [uid])).rows;

    const WHO = [["crew", E.CREW, "DS"], ["office", E.OFFICE, "D"]];

    for (const [who, emp, work] of WHO) {
        await step(`roster edits: a leave day changed to anything else is given back (${who})`, async () => {
            for (const code of ["SL", "SP", "ST", "B", work]) {
                await reset(emp, work);
                await leave(emp, "annual", "2033-06-06", "2033-06-08");
                same(await taken(emp), 3, "before");
                await set(emp, "2033-06-07", code);
                same(await taken(emp), 2, `after ${code}`);
            }
        });

        await step(`roster edits: an annual day moved costs one day, not two (${who})`, async () => {
            await reset(emp, work);
            await leave(emp, "annual", "2033-06-07", "2033-06-07");
            await set(emp, "2033-06-07", "B");
            await set(emp, "2033-06-08", "AL");
            same(await taken(emp), 1, "taken");
        });

        await step(`roster edits: a cleared day stays charged, and so does a month with no roster (${who})`, async () => {
            await reset(emp, work);
            await leave(emp, "annual", "2033-06-06", "2033-06-07");
            await set(emp, "2033-06-07", null);
            same(await taken(emp), 2, "cleared");
            await reset(emp, null);
            await leave(emp, "annual", "2033-06-06", "2033-06-07");
            same(await taken(emp), 2, "no roster");
        });

        await step(`roster edits: leave from before approvals wrote the roster counts as before (${who})`, async () => {
            await reset(emp, work);
            await db.query(`insert into public.leave_requests
                (id, employee_id, leave_type, start_date, end_date, days_requested, status, on_roster)
                values (gen_random_uuid(), $1, 'annual', '2033-06-06', '2033-06-07', 2, 'approved', false)`, [emp]);
            same(await taken(emp), 2, "taken");
        });

        await step(`roster edits: sick leave replaces AL, and cancelling puts it back (${who})`, async () => {
            await reset(emp, "AL");
            same(await taken(emp), 5, "before");
            const id = await leave(emp, "sick", "2033-06-06", "2033-06-08");
            same(await cells(emp), "SL,SL,SL,AL,AL", "cells");
            same(await taken(emp), 2, "after");
            await cancel(emp === E.CREW ? U.CREW : U.OFFICE, id);
            same(await cells(emp), "AL,AL,AL,AL,AL", "cancelled");
            same(await taken(emp), 5, "cancelled");
        });

        await step(`roster edits: the check predicts exactly what the edit does, and keeps nothing (${who})`, async () => {
            for (const type of [null, "annual", "sick", "old"]) {
                for (const from of [work, "AL", "B", null]) {
                    for (const to of ["AL", "SL", "B", work, null]) {
                        await reset(emp, work);
                        if (type === "old") {
                            await db.query(`insert into public.leave_requests
                                (id, employee_id, leave_type, start_date, end_date, days_requested, status, on_roster)
                                values (gen_random_uuid(), $1, 'annual', '2033-06-07', '2033-06-08', 2, 'approved', false)`, [emp]);
                        } else if (type) await leave(emp, type, "2033-06-07", "2033-06-08");
                        await set(emp, "2033-06-07", from);
                        const label = `${type} ${from} -> ${to}`;

                        const before = await balance(emp);
                        const was = await cells(emp);
                        const j = await effect([{ employee_id: emp, date: "2033-06-07", shift_code: to }]);
                        same(await cells(emp), was, `${label}: cells after the check`);
                        same(await balance(emp), before, `${label}: balance after the check`);

                        await set(emp, "2033-06-07", to);
                        const after = await balance(emp);
                        if (before !== after && j.length !== 1) throw new Error(`${label}: balance ${before} -> ${after}, not announced`);
                        if (j.length) same([j[0].balance_before, j[0].balance_after], [before, after].map((n) => Math.round(n * 100) / 100), label);
                    }
                }
            }
        });
    }

    await step("roster edits: the check names the leave, the day with no request, and the cleared day", async () => {
        await reset(E.OFFICE, "D");
        const id = await leave(E.OFFICE, "annual", "2033-06-06", "2033-06-07");
        let [j] = await effect([{ employee_id: E.OFFICE, date: "2033-06-07", shift_code: "B" }]);
        same(j.employee_name, "Olla Office", "name");
        const l = j.leaves[0];
        same([j.leaves.length, l.id, l.leave_type, l.start_date, l.end_date],
            [1, id, "annual", "2033-06-06", "2033-06-07"], "leave");
        const d = j.leaves[0].days[0];
        same([d.date, d.from_code, d.to_code, d.still_charged], ["2033-06-07", "AL", "B", false], "day");
        same(j.balance_after - j.balance_before, 1, "gives a day back");

        [j] = await effect([{ employee_id: E.OFFICE, date: "2033-06-07", shift_code: null }]);
        same([j.leaves[0].days[0].still_charged, j.balance_after - j.balance_before], [true, 0], "cleared");

        [j] = await effect([{ employee_id: E.OFFICE, date: "2033-06-09", shift_code: "AL" }]);
        same([j.leaves, j.unrequested_days, j.balance_after - j.balance_before], [[], ["2033-06-09"], -1], "AL with no request");

        same(await effect([{ employee_id: E.OFFICE, date: "2033-06-09", shift_code: "TW" }]), [], "an ordinary edit");

        // A proposal that moves the day: one leave named, the balance level.
        [j] = await effect([
            { employee_id: E.OFFICE, date: "2033-06-07", shift_code: "D" },
            { employee_id: E.OFFICE, date: "2033-06-08", shift_code: "AL" },
        ]);
        same([j.leaves.length, j.balance_after - j.balance_before], [1, 0], "moved");
    });

    await step("roster edits: a day of sick leave is named, with the annual balance unchanged", async () => {
        await reset(E.CREW, "DS");
        await leave(E.CREW, "sick", "2033-06-06", "2033-06-07");
        const [j] = await effect([{ employee_id: E.CREW, date: "2033-06-07", shift_code: "DS" }]);
        same([j.leaves[0].leave_type, j.balance_after - j.balance_before], ["sick", 0], "sick");
    });

    await step("roster edits: only an administrator can run the check, and the helpers are closed", async () => {
        for (const sql of [
            `select public.schedules_edit_effect('${JUN}', '[]'::jsonb)`,
            `select * from public.leaves_charged_days(array['${E.OFFICE}'::uuid], '2033-06-30')`,
            `select public.schedules_change_cell('${JUN}', '${E.OFFICE}', '2033-06-07', 'B')`,
            `select * from public.leave_day_changes`,
        ]) {
            let refused = false;
            try { await tx(U.OFFICE, sql); } catch { refused = true; }
            if (!refused) throw new Error(`allowed: ${sql}`);
        }
    });

    await step("roster edits: the request records the day, its latest code, and forgets it when put back", async () => {
        await reset(E.OFFICE, "D");
        const id = await leave(E.OFFICE, "annual", "2033-06-06", "2033-06-08");
        same(await changed(U.OFFICE, id), [], "at first");

        await set(E.OFFICE, "2033-06-07", "SP");
        let c = await changed(U.OFFICE, id);
        same([c.length, c[0].date, c[0].from_code, c[0].to_code], [1, "2033-06-07", "AL", "SP"], "changed");
        if (!c[0].changed_by_name || !c[0].changed_at) throw new Error(`by ${JSON.stringify(c[0])}`);

        await set(E.OFFICE, "2033-06-07", "B");
        c = await changed(U.OFFICE, id);
        same([c.length, c[0].from_code, c[0].to_code], [1, "AL", "B"], "changed twice");

        const lr = await one(`select status, start_date::text s, end_date::text e, days_requested n from public.leave_requests where id = $1`, [id]);
        same([lr.status, lr.s, lr.e, lr.n], ["approved", "2033-06-06", "2033-06-08", 3], "the request itself");

        await set(E.OFFICE, "2033-06-07", "AL");
        same(await changed(U.OFFICE, id), [], "put back");
    });

    await step("roster edits: regenerating the month writes the leave back and forgets the change", async () => {
        await reset(E.CREW, "DS");
        const id = await leave(E.CREW, "annual", "2033-06-06", "2033-06-07");
        await set(E.CREW, "2033-06-07", "B");
        same((await changed(U.CREW, id)).length, 1, "changed");
        await tx(DIRECTOR, `select public.schedules_apply_roster_pattern(
            array[$1::uuid], '[{"shift_code":"DS","days":1}]'::jsonb,
            '2033-06-06', '2033-06-10', 0, true, false, false, false)`, [E.CREW]);
        same(await cells(E.CREW), "AL,AL,DS,DS,DS", "cells");
        same(await changed(U.CREW, id), [], "forgotten");
        same(await taken(E.CREW), 2, "taken");
    });

    await step("roster edits: the employee is told once per edit, with a link to the request", async () => {
        await reset(E.OFFICE, "D");
        const id = await leave(E.OFFICE, "annual", "2033-06-06", "2033-06-08");
        await db.query(`delete from public.notifications where user_id = $1`, [U.OFFICE]);
        await set(E.OFFICE, "2033-06-09", "TW");
        same((await notes(U.OFFICE)).length, 0, "an unrelated edit");
        await set(E.OFFICE, "2033-06-07", "B");
        const n = await notes(U.OFFICE);
        same([n.length, n[0].source_id, n[0].payload.link.path, n[0].payload.tone],
            [1, id, `/leaves?open=${id}`, "reminder"], "one note");
        same(n[0].payload.details, [["Tue 7 Jun", "AL → B"]], "details");
    });

    const propose = async (uid, items) => {
        // Straight in: who may propose for whom is not under test here.
        const rid = (await one(`insert into public.shift_change_requests (id, schedule_id, status, requested_by_id)
                                values (gen_random_uuid(), $1, 'pending', $2) returning id`, [JUN, uid])).id;
        for (const [emp, day, from, to] of items)
            await db.query(`insert into public.shift_change_items
                (id, request_id, employee_id, date, current_code, requested_code, status)
                values (gen_random_uuid(), $1, $2, $3, $4, $5, 'pending')`, [rid, emp, day, from, to]);
        return rid;
    };
    const review = (rid) => tx(DIRECTOR, `select public.review_shift_change($1::uuid)`, [rid]);

    await step("roster edits: a proposal sends one note per request, and none for one's own proposal", async () => {
        await reset(E.OFFICE, "D");
        const id = await leave(E.OFFICE, "annual", "2033-06-06", "2033-06-08");
        await db.query(`delete from public.notifications where user_id = $1`, [U.OFFICE]);
        await review(await propose(U.OTHER, [
            [E.OFFICE, "2033-06-06", "AL", "D"], [E.OFFICE, "2033-06-07", "AL", "D"]]));
        const n = await notes(U.OFFICE);
        same([n.length, n[0].payload.details.length], [1, 2], "a colleague's proposal");
        same((await changed(U.OFFICE, id)).length, 2, "recorded");
        same(await taken(E.OFFICE), 1, "taken");

        await review(await propose(U.OFFICE, [[E.OFFICE, "2033-06-08", "AL", "D"]]));
        same((await notes(U.OFFICE)).length, 1, "her own proposal");
        same((await changed(U.OFFICE, id)).length, 3, "recorded too");
    });

    await step("roster edits: the log names the employee, both codes and the leave", async () => {
        await reset(E.OFFICE, "D");
        await leave(E.OFFICE, "annual", "2033-06-06", "2033-06-07");
        await set(E.OFFICE, "2033-06-07", "B");
        const r = await db.query(`select description d from public.activity_logs
                                   where action = 'SCHEDULE_CELL_UPDATED' and description like '%Olla Office%2033-06-07 from AL to B%'`);
        if (!r.rows.some((x) => /approved annual leave, 2033-06-06 to 2033-06-07/.test(x.d)))
            throw new Error(JSON.stringify(r.rows));
    });

    await step("office-day fill: a month made after the approval holds the leave, and cancelling gives D", async () => {
        await reset(E.OFFICE, null);
        const id = await leave(E.OFFICE, "annual", "2033-08-02", "2033-08-03");
        const AUG = "1cb00000-0000-0000-0000-000000000002";
        const create = () => db.query(`insert into public.work_schedules (id, name, start_date, end_date, status)
                                       values ($1, 'August 2033', '2033-08-01', '2033-08-31', 'draft')`, [AUG]);
        const fill = () => db.query(`select public.schedules_fill_office_days($1, $2)`, [E.OFFICE, AUG]);
        const takenAug = async () =>
            (await one(`select taken n from public.leaves_annual_position($1, '2033-08-31')`, [E.OFFICE])).n;

        await create();
        await fill();
        same(await cells(E.OFFICE, "2033-08-01", "2033-08-07"), "D,AL,AL,D,D,B,B", "filled");
        same(await takenAug(), 2, "taken");

        // Deleted, made and filled again: the old records do not get in the way.
        await db.query(`delete from public.work_schedules where id = $1`, [AUG]);
        await create();
        await fill();
        same(await cells(E.OFFICE, "2033-08-01", "2033-08-07"), "D,AL,AL,D,D,B,B", "filled again");
        same(await takenAug(), 2, "taken again");

        await cancel(U.OFFICE, id);
        same(await cells(E.OFFICE, "2033-08-01", "2033-08-07"), "D,D,D,D,D,B,B", "cancelled");
        await db.query(`delete from public.work_schedules where id = $1`, [AUG]);
    });

    await step("going live: a D the fill wrote over leave becomes AL, one set by hand stays, and twice is the same", async () => {
        await reset(E.OFFICE, null);
        await leave(E.OFFICE, "annual", "2033-06-06", "2033-06-07");
        // As the old fill left it: D over the leave, with no record.
        await db.query(`insert into public.shift_assignments (id, schedule_id, employee_id, date, shift_code)
            select gen_random_uuid(), $1, $2, d::date, 'D' from generate_series('2033-06-06'::date, '2033-06-10', interval '1 day') d`,
            [JUN, E.OFFICE]);
        // Tomi's: the leave wrote AL and somebody set it back, before this migration.
        await reset(E.OTHER, "D");
        await leave(E.OTHER, "annual", "2033-06-06", "2033-06-07");
        await db.query(`update public.shift_assignments set shift_code = 'D' where employee_id = $1 and date = '2033-06-07'`, [E.OTHER]);

        const dir = join(import.meta.dirname, "..", "..", "migrations");
        const sql = readFileSync(join(dir, readdirSync(dir).find((f) => f.endsWith("_roster_edits_over_leave.sql"))), "utf8")
            // A Windows checkout may give the file CRLF endings.
            .replace(/\r\n/g, "\n");
        for (const run of ["first", "second"]) {
            // The repair alone: replaying the whole file would undo later redefinitions.
            const a = sql.indexOf("do $$\ndeclare\n    n int;"), b = sql.indexOf("\n$$;", a);
            if (a < 0) throw new Error("repair block not found");
            await db.exec(sql.slice(a, b + 4));
            same(await cells(E.OFFICE), "AL,AL,D,D,D", `${run}: filled over`);
            same(await cells(E.OTHER), "AL,D,D,D,D", `${run}: set by hand`);
            same([await taken(E.OFFICE), await taken(E.OTHER)], [2, 1], `${run}: taken`);
        }
    });

    for (const e of Object.values(E)) await reset(e, null);
    await db.query(`delete from public.work_schedules where id = $1`, [JUN]);
};
