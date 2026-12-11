// Schedules (the roster): visibility by work pattern, the grid's name list,
// proposals and review, the rotation generator, and the holiday calendar.
// Ported from backend tests/test_schedule_routes.py and
// tests/test_schedule_visibility.py.
import { readFileSync } from "node:fs";

export default async ({ db, step, tx, people }) => {
    const { DIRECTOR, PETER, HIMAWAN } = people;

    // Users -- auth row first; the trigger provisions the profile.
    const U = {
        OFFICE: "5c000000-0000-0000-0000-000000000001", // Bintang, office-day
        CREW: "5c000000-0000-0000-0000-000000000002",   // Lintang, roster
        BACKUP: "5c000000-0000-0000-0000-000000000003", // Nessy, office-day + back-up
        ORPHAN: "5c000000-0000-0000-0000-000000000004", // an account with no row yet
        NOBODY: "5c000000-0000-0000-0000-000000000005", // an account with no row at all
    };
    const E = {
        OFFICE: "5ce00000-0000-0000-0000-000000000001",
        CREW: "5ce00000-0000-0000-0000-000000000002",
        BACKUP: "5ce00000-0000-0000-0000-000000000003",
        FORMER: "5ce00000-0000-0000-0000-000000000004",
        FOUNDER: "5ce00000-0000-0000-0000-000000000005",
        ORPHAN: "5ce00000-0000-0000-0000-000000000006",
    };
    const FEB = "5cb00000-0000-0000-0000-000000000001"; // February 2029, published
    const MAR = "5cb00000-0000-0000-0000-000000000002"; // March 2029, published
    const DRAFT = "5cb00000-0000-0000-0000-000000000003"; // June 2029, draft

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
        ${authUser(U.OFFICE, "bintang.s@dtgeotech.com", "Bintang Test")},
        ${authUser(U.CREW, "lintang.s@dtgeotech.com", "Lintang Test")},
        ${authUser(U.BACKUP, "nessy.s@dtgeotech.com", "Nessy Test")},
        ${authUser(U.ORPHAN, "Orphan.S@dtgeotech.com", "Orphan Test")},
        ${authUser(U.NOBODY, "nobody.s@dtgeotech.com", "Nobody Test")};

        insert into public.employees (id, employee_id, first_name, last_name, email, department,
                                      position, date_of_joining, annual_leave_opening_balance,
                                      user_id, work_pattern, is_backup_engineer, is_active,
                                      is_management_role, kpi_review_required) values
          ('${E.OFFICE}','SCH-01','Bintang','Test','bintang.s@dtgeotech.com','Ops','Engineer','2029-01-01',0,'${U.OFFICE}','office_day',false,true,false,true),
          ('${E.CREW}','SCH-02','Lintang','Test','lintang.s@dtgeotech.com','Ops','Engineer','2025-04-01',0,'${U.CREW}','roster',false,true,false,true),
          ('${E.BACKUP}','SCH-03','Nessy','Test','nessy.s@dtgeotech.com','Ops','Engineer','2025-04-01',0,'${U.BACKUP}','office_day',true,true,false,true),
          ('${E.FORMER}','SCH-04','Isabella','Test','isabella.s@dtgeotech.com','Ops','Engineer','2025-04-01',0,null,'roster',false,false,false,true),
          ('${E.FOUNDER}','SCH-05','Mark','Test','mark.s@dtgeotech.com','Management','Director','2020-01-01',0,null,'office_day',false,true,true,false),
          -- Imported from the workbook: no account linked, email differs by case.
          ('${E.ORPHAN}','SCH-06','Orphan','Test','orphan.s@dtgeotech.com','Ops','Engineer','2025-04-01',5,null,'roster',false,true,false,true);

        insert into public.work_schedules (id, name, start_date, end_date, status) values
          ('${FEB}','February 2029','2029-02-01','2029-02-28','published'),
          ('${MAR}','March 2029','2029-03-01','2029-03-31','published'),
          ('${DRAFT}','June 2029','2029-06-01','2029-06-30','draft');

        insert into public.shift_assignments (id, schedule_id, employee_id, date, shift_code)
        select gen_random_uuid(), '${FEB}', e.id, '2029-02-02',
               case when e.work_pattern::text = 'office_day' then 'D' else 'DS' end
          from public.employees e
         where e.id in ('${E.OFFICE}','${E.CREW}','${E.BACKUP}','${E.FORMER}','${E.ORPHAN}');

        -- Lintang ends March three days into a night block of DS4/NS4/B4.
        insert into public.shift_assignments (id, schedule_id, employee_id, date, shift_code)
        select gen_random_uuid(), '${MAR}', '${E.CREW}', d::date,
               case when d::date <= '2029-03-28' then 'DS' else 'NS' end
          from generate_series('2029-03-25'::date, '2029-03-31'::date, interval '1 day') d;
    `);

    const expectError = async (fn, code, pattern) => {
        try {
            await fn();
        } catch (e) {
            if (code && e.code !== code) throw new Error(`code ${e.code}: ${e.message}`);
            if (pattern && !pattern.test(e.message)) throw new Error(`wrong error: ${e.message}`);
            return e;
        }
        throw new Error("expected a raise");
    };
    const detail = async (uid, id = FEB) =>
        (await tx(uid, `select public.get_schedule_detail($1::uuid) j`, [id])).rows[0].j;
    const names = async (uid, id = FEB) =>
        new Set((await detail(uid, id)).assignments.map((a) => a.employee_name));

    // Whose cells of a month a plain read of the table returns to this user.
    const cellOwners = async (uid, id = FEB) =>
        (await tx(uid, `select distinct employee_id from public.shift_assignments
                         where schedule_id = $1`, [id])).rows.map((x) => x.employee_id);

    // --- visibility -------------------------------------------------------
    // Staff see their own work pattern (20261204000100): the crew the crew,
    // the office the office. A back-up engineer covering the roster and the
    // crew see each other for that month, Management sees both groups, and
    // finance has no exception. Former staff, leave reasons and colleagues'
    // balances stay an administrator's.
    await step("office-day staff cannot see the roster crew", async () => {
        const n = await names(U.OFFICE);
        if (n.has("Lintang Test")) throw new Error("an office-day engineer saw the crew");
        if (!n.has("Nessy Test")) throw new Error("an office-day colleague is missing");
        if (!n.has("Bintang Test")) throw new Error("lost their own schedule");
    });

    await step("the roster crew cannot see the office-day staff", async () => {
        const n = await names(U.CREW);
        if (n.has("Bintang Test")) throw new Error("a roster engineer saw the office-day staff");
        if (n.has("Nessy Test")) throw new Error("the back-up engineer shows in an office month");
        if (!n.has("Orphan Test")) throw new Error("a crew colleague is missing");
        if (!n.has("Lintang Test")) throw new Error("lost their own schedule");
    });

    // February with Nessy covering: a night shift on the 2nd and, so that
    // "her whole row" has something to mean, an office day on the 5th.
    const nessyCovers = async (fn) => {
        await db.exec(`update public.shift_assignments set shift_code = 'NS'
                        where schedule_id = '${FEB}' and employee_id = '${E.BACKUP}';
                       insert into public.shift_assignments (id, schedule_id, employee_id, date, shift_code)
                       values (gen_random_uuid(), '${FEB}', '${E.BACKUP}', '2029-02-05', 'D');`);
        try {
            await fn();
        } finally {
            await db.exec(`delete from public.shift_assignments
                            where schedule_id = '${FEB}' and employee_id = '${E.BACKUP}' and date = '2029-02-05';
                           update public.shift_assignments set shift_code = 'D'
                            where schedule_id = '${FEB}' and employee_id = '${E.BACKUP}';`);
        }
    };
    const withoutBackupFlag = async (id, fn) => {
        await db.exec(`update public.employees set is_backup_engineer = false where id = '${id}'`);
        try {
            await fn();
        } finally {
            await db.exec(`update public.employees set is_backup_engineer = true where id = '${id}'`);
        }
    };

    await step("the back-up engineer sees the crew only in a month she works it", async () => {
        // February: Nessy is on office days (D), flag or no flag -- no crew.
        const off = await names(U.BACKUP);
        if (off.has("Lintang Test")) throw new Error("the flag alone opened the roster");
        if (!off.has("Nessy Test") || !off.has("Bintang Test")) throw new Error([...off].join(","));
        if ((await cellOwners(U.BACKUP)).includes(E.CREW))
            throw new Error("a plain table read showed the crew in an office month");

        await nessyCovers(async () => {
            const on = await names(U.BACKUP);
            for (const x of ["Lintang Test", "Nessy Test", "Bintang Test"])
                if (!on.has(x)) throw new Error(`covering, she cannot see ${x}`);
            if (!(await cellOwners(U.BACKUP)).includes(E.CREW))
                throw new Error("the table read disagrees with the detail");
            // March holds none of her cells: covering February opens February only.
            if ((await cellOwners(U.BACKUP, MAR)).includes(E.CREW))
                throw new Error("covering one month opened another");

            // Without the capability a shift does not open the crew's rows.
            await withoutBackupFlag(E.BACKUP, async () => {
                if ((await names(U.BACKUP)).has("Lintang Test")) throw new Error("clearing back-up kept the roster");
            });
        });
    });

    await step("the crew sees the back-up engineer's whole row in a month she works it", async () => {
        await nessyCovers(async () => {
            const d = await detail(U.CREW);
            const hers = d.assignments.filter((a) => a.employee_id === E.BACKUP).map((a) => a.shift_code).sort();
            if (hers.join(",") !== "D,NS") throw new Error(`her row to the crew: ${hers.join(",")}`);
            const total = d.working_days.find((w) => w.employee_id === E.BACKUP);
            if (total?.work_pattern !== "office_day") throw new Error("her totals row is missing");
            if (d.assignments.some((a) => a.employee_id === E.OFFICE))
                throw new Error("covering opened the rest of the office to the crew");

            const owners = await cellOwners(U.CREW);
            if (!owners.includes(E.BACKUP)) throw new Error("the table read disagrees with the detail");
            if (owners.includes(E.OFFICE)) throw new Error("the table read showed the office");

            // A shift without the capability shows the crew nothing of her.
            await withoutBackupFlag(E.BACKUP, async () => {
                if ((await names(U.CREW)).has("Nessy Test")) throw new Error("a shift alone showed her to the crew");
                if ((await cellOwners(U.CREW)).includes(E.BACKUP)) throw new Error("the table read showed her");
            });
        });

        // A month she holds only office days in: the crew sees nothing of her.
        await db.exec(`insert into public.shift_assignments (id, schedule_id, employee_id, date, shift_code)
                       values (gen_random_uuid(), '${MAR}', '${E.BACKUP}', '2029-03-05', 'D')`);
        try {
            if ((await names(U.CREW, MAR)).has("Nessy Test")) throw new Error("an office month showed her to the crew");
            if ((await cellOwners(U.CREW, MAR)).includes(E.BACKUP)) throw new Error("the table read showed her");
            if (!(await names(U.BACKUP, MAR)).has("Nessy Test")) throw new Error("she lost her own row");
        } finally {
            await db.exec(`delete from public.shift_assignments
                            where schedule_id = '${MAR}' and employee_id = '${E.BACKUP}'`);
        }
    });

    await step("Management sees both groups, and nothing more", async () => {
        const leave = (await db.query(`insert into public.leave_requests
                (id, employee_id, leave_type, start_date, end_date, days_requested, status)
              values (gen_random_uuid(), $1, 'bereavement', '2029-02-20', '2029-02-21', 2, 'approved')
              returning id`, [E.CREW])).rows[0].id;
        await db.exec(`update public.employees set is_management_role = true where id = '${E.OFFICE}'`);
        try {
            const d = await detail(U.OFFICE);
            const n = new Set(d.assignments.map((a) => a.employee_name));
            for (const x of ["Bintang Test", "Nessy Test", "Lintang Test", "Orphan Test"])
                if (!n.has(x)) throw new Error(`a manager cannot see ${x}`);
            if (n.has("Isabella Test")) throw new Error("a manager saw a former employee");
            if (d.leaves.length !== 0) throw new Error(`a manager got ${JSON.stringify(d.leaves)}`);
            const balances = Object.fromEntries(d.working_days.map((w) => [w.employee_name, w.annual_leave_days]));
            if (typeof balances["Bintang Test"] !== "number") throw new Error(`own balance ${balances["Bintang Test"]}`);
            if (balances["Lintang Test"] !== null) throw new Error(`a colleague's balance ${balances["Lintang Test"]}`);

            const owners = await cellOwners(U.OFFICE);
            if (!owners.includes(E.CREW)) throw new Error("the table read disagrees with the detail");
            if (owners.includes(E.FORMER)) throw new Error("the table read showed a former employee");
            await expectError(() => detail(U.OFFICE, DRAFT), "PT404");

            const list = (await tx(U.OFFICE, `select public.schedules_list_employees() j`)).rows[0].j;
            if (!list.some((x) => x.id === E.CREW)) throw new Error("a manager's name list lacks the crew");
            if (list.some((x) => x.id === E.FORMER)) throw new Error("a manager's name list holds a former employee");
        } finally {
            await db.exec(`update public.employees set is_management_role = false where id = '${E.OFFICE}'`);
            await db.query(`delete from public.leave_requests where id = $1`, [leave]);
        }
    });

    await step("administrators see everyone, former staff included; colleagues do not", async () => {
        for (const who of [DIRECTOR, PETER]) {
            const n = await names(who);
            for (const x of ["Bintang Test", "Lintang Test", "Nessy Test", "Isabella Test"])
                if (!n.has(x)) throw new Error(`${who} cannot see ${x}`);
        }
        for (const who of [U.OFFICE, U.CREW, U.BACKUP]) {
            if ((await names(who)).has("Isabella Test")) throw new Error(`${who} saw a former employee`);
        }
    });

    await step("finance has no exception: office-day finance sees no crew", async () => {
        // Payroll counts shift days in the database, not through this view.
        const n = await names(HIMAWAN);
        if (!n.has("Bintang Test") || !n.has("Nessy Test")) throw new Error([...n].join(","));
        if (n.has("Lintang Test")) throw new Error("finance saw the crew");
        if (n.has("Isabella Test")) throw new Error("finance saw a former employee");
        if ((await cellOwners(HIMAWAN)).includes(E.CREW)) throw new Error("the table read showed the crew");
    });

    await step("totals carry the work pattern", async () => {
        const w = (await detail(DIRECTOR)).working_days;
        const by = Object.fromEntries(w.map((x) => [x.employee_name, x.work_pattern]));
        if (by["Lintang Test"] !== "roster") throw new Error(JSON.stringify(by));
        if (by["Bintang Test"] !== "office_day") throw new Error(JSON.stringify(by));
        if (by["Nessy Test"] !== "office_day") throw new Error("back-up is still office-day staff");
    });

    await step("RLS on shift_assignments applies the same rule: no other group, no drafts, no leavers", async () => {
        const crew = await cellOwners(U.CREW);
        if (crew.includes(E.OFFICE)) throw new Error("crew read an office-day row");
        if (crew.includes(E.BACKUP)) throw new Error("crew read the back-up engineer's row in an office month");
        if (!crew.includes(E.CREW)) throw new Error("crew lost their own row");
        if (!crew.includes(E.ORPHAN)) throw new Error("crew cannot read a crew colleague's row");
        if (crew.includes(E.FORMER)) throw new Error("crew read a former employee's row");
        const office = await cellOwners(U.OFFICE);
        if (office.includes(E.CREW)) throw new Error("office-day staff read a crew row");
        if (!office.includes(E.OFFICE) || !office.includes(E.BACKUP)) throw new Error("office-day staff lost the office");
        if ((await cellOwners(U.NOBODY)).length !== 0) throw new Error("an account with no employee record read cells");

        // A draft is nobody's but an administrator's, the row's own group included.
        await db.query(`insert into public.shift_assignments (id, schedule_id, employee_id, date, shift_code)
                        values (gen_random_uuid(), $1, $2, '2029-06-15', 'DS')
                        on conflict (schedule_id, employee_id, date) do nothing`, [DRAFT, E.CREW]);
        try {
            const d = await tx(U.CREW, `select count(*)::int n from public.shift_assignments
                                         where schedule_id = $1`, [DRAFT]);
            if (d.rows[0].n !== 0) throw new Error("a draft's cells were readable");
            if (!(await cellOwners(DIRECTOR, DRAFT)).includes(E.CREW)) throw new Error("an administrator cannot read a draft");
        } finally {
            await db.query(`delete from public.shift_assignments
                             where schedule_id = $1 and employee_id = $2 and date = '2029-06-15'`, [DRAFT, E.CREW]);
        }
    });

    await step("a deactivated employee still sees their own row", async () => {
        await db.exec(`update public.employees set is_active = false where id = '${E.OFFICE}'`);
        try {
            const n = await names(U.OFFICE);
            if (!n.has("Bintang Test")) throw new Error("lost their own row");
            // Nessy is office-day too: it is the leaving, not the split, that hides him.
            if ((await names(U.BACKUP)).has("Bintang Test")) throw new Error("a colleague saw the leaver");
        } finally {
            await db.exec(`update public.employees set is_active = true where id = '${E.OFFICE}'`);
        }
    });

    await step("the leave list, with its leave types, goes to administrators only", async () => {
        const id = (await db.query(`insert into public.leave_requests
                (id, employee_id, leave_type, start_date, end_date, days_requested, status)
              values (gen_random_uuid(), $1, 'bereavement', '2029-02-20', '2029-02-21', 2, 'approved')
              returning id`, [E.CREW])).rows[0].id;
        try {
            const staff = await detail(U.OFFICE);
            if (staff.leaves.length !== 0) throw new Error(`staff got ${JSON.stringify(staff.leaves)}`);
            const own = await detail(U.CREW);
            if (own.leaves.length !== 0) throw new Error("the list goes to administrators only");
            const admin = await detail(DIRECTOR);
            if (!admin.leaves.some((l) => l.employee_id === E.CREW && l.leave_type === "bereavement"))
                throw new Error(`admin got ${JSON.stringify(admin.leaves)}`);
        } finally {
            await db.query(`delete from public.leave_requests where id = $1`, [id]);
        }
    });

    await step("the annual leave balance: own row and administrators only", async () => {
        const staff = Object.fromEntries((await detail(U.OFFICE)).working_days
            .map((x) => [x.employee_name, x.annual_leave_days]));
        if (typeof staff["Bintang Test"] !== "number") throw new Error(`own balance ${staff["Bintang Test"]}`);
        // Nessy, not Lintang: the crew is no longer in an office viewer's response.
        if (staff["Nessy Test"] !== null) throw new Error(`a colleague's balance ${staff["Nessy Test"]}`);
        if ("Lintang Test" in staff) throw new Error("the crew's totals reached an office viewer");
        const admin = (await detail(DIRECTOR)).working_days;
        if (admin.some((x) => typeof x.annual_leave_days !== "number"))
            throw new Error(`admin balances ${JSON.stringify(admin.map((x) => x.annual_leave_days))}`);
    });

    await step("the grid's name list is scoped, active only, founders left out", async () => {
        const list = async (uid) => (await tx(uid, `select public.schedules_list_employees() j`)).rows[0].j;
        const has = (rows, id) => rows.some((x) => x.id === id);

        const all = await list(DIRECTOR);
        if (has(all, E.FOUNDER)) throw new Error("a founder is a roster row");
        if (has(all, E.FORMER)) throw new Error("a former employee is listed");
        if (!has(all, E.CREW) || !has(all, E.OFFICE)) throw new Error("rows missing");
        const keys = Object.keys(all[0]).sort().join(",");
        if (keys !== "employee_id,first_name,id,is_backup_engineer,last_name,position,work_pattern")
            throw new Error(`shape ${keys}`);

        // The office: office-day staff and nobody else.
        const office = await list(U.OFFICE);
        if (!has(office, E.OFFICE) || !has(office, E.BACKUP)) throw new Error("office user lacks the office");
        const strays = office.filter((x) => x.work_pattern !== "office_day");
        if (strays.length) throw new Error(`office user got ${strays.map((x) => x.first_name).join(",")}`);

        // The crew: the crew, and the back-up engineers by name -- in any
        // month, because the list is loaded once. A name is not a row:
        // February is an office month for Nessy, and none of her cells come.
        const crew = await list(U.CREW);
        if (!has(crew, E.CREW) || !has(crew, E.ORPHAN)) throw new Error("crew user lacks the crew");
        if (!has(crew, E.BACKUP)) throw new Error("crew user lacks the back-up engineer's name");
        const others = crew.filter((x) => x.work_pattern !== "roster" && !x.is_backup_engineer);
        if (others.length) throw new Error(`crew user got ${others.map((x) => x.first_name).join(",")}`);
        if (has(crew, E.FORMER)) throw new Error("crew user got a former employee");
        if ((await detail(U.CREW)).assignments.some((a) => a.employee_id === E.BACKUP))
            throw new Error("the back-up engineer's cells came with her name");

        // The back-up engineer: the office and the crew's names.
        const backup = await list(U.BACKUP);
        if (!has(backup, E.OFFICE) || !has(backup, E.CREW)) throw new Error("back-up engineer lacks a name");

        // An account with no employee record is given nothing.
        const nobody = await list(U.NOBODY);
        if (nobody.length !== 0) throw new Error(`an unlinked account got ${nobody.length} names`);
        if ((await detail(U.NOBODY)).assignments.length !== 0) throw new Error("an unlinked account got rows");
    });

    await step("the period list pages, and hides drafts from employees", async () => {
        const a = (await tx(DIRECTOR, `select public.schedules_list(1, 100) j`)).rows[0].j;
        const e = (await tx(U.CREW, `select public.schedules_list(1, 100) j`)).rows[0].j;
        if (!a.items.some((s) => s.id === DRAFT)) throw new Error("admin lost the draft");
        if (e.items.some((s) => s.status !== "published")) throw new Error("employee saw a draft");
        if (e.total !== e.items.length || a.page_size !== 100) throw new Error(JSON.stringify(e));
        const dates = a.items.map((s) => s.start_date);
        if ([...dates].sort().reverse().join() !== dates.join()) throw new Error("not newest first");
        await expectError(() => tx(U.CREW, `select public.schedules_list(1, 101)`), "PT422");
    });

    // --- proposals --------------------------------------------------------
    await step("dates outside the period are refused, listed as the backend did", async () => {
        await expectError(() => tx(U.CREW, `select public.propose_shift_changes($1::uuid, $2::jsonb, null)`, [FEB,
            JSON.stringify([{ employee_id: E.CREW, date: "2029-03-04", requested_code: "AL" }])]),
            "P0001", /^These dates fall outside the period: \['2029-03-04'\]$/);
    });

    await step("the same day twice, or a code off the legend, is a 422", async () => {
        await expectError(() => tx(U.CREW, `select public.propose_shift_changes($1::uuid, $2::jsonb, null)`, [FEB,
            JSON.stringify([{ employee_id: E.CREW, date: "2029-02-03", requested_code: "AL" },
                            { employee_id: E.CREW, date: "2029-02-03", requested_code: "SL" }])]),
            "PT422", /more than once/);
        await expectError(() => tx(U.CREW, `select public.propose_shift_changes($1::uuid, $2::jsonb, null)`, [FEB,
            JSON.stringify([{ employee_id: E.CREW, date: "2029-02-03", requested_code: "XX" }])]),
            "PT422");
    });

    await step("an unclaimed roster row is adopted on the first proposal", async () => {
        await db.exec(`update public.employees set user_id = null where id = '${E.ORPHAN}'`);
        const r = await tx(U.ORPHAN, `select public.propose_shift_changes($1::uuid, $2::jsonb, 'swap') j`, [FEB,
            JSON.stringify([{ employee_id: E.ORPHAN, date: "2029-02-06", requested_code: "AL" }])]);
        if (r.rows[0].j.status !== "pending") throw new Error(JSON.stringify(r.rows[0].j));
        const e = await db.query(`select user_id from public.employees where id = '${E.ORPHAN}'`);
        if (e.rows[0].user_id !== U.ORPHAN) throw new Error(`user_id ${e.rows[0].user_id}`);
    });

    await step("a clash names the day already awaiting approval", async () => {
        await expectError(() => tx(U.ORPHAN, `select public.propose_shift_changes($1::uuid, $2::jsonb, null)`, [FEB,
            JSON.stringify([{ employee_id: E.ORPHAN, date: "2029-02-06", requested_code: "SL" }])]),
            "PT409", /awaiting approval: \['2029-02-06'\]/);
    });

    await step("an employee sees only proposals on their own row", async () => {
        // The administrator proposes against Lintang's row: it is Lintang's too.
        await tx(DIRECTOR, `select public.propose_shift_changes($1::uuid, $2::jsonb, null)`, [FEB,
            JSON.stringify([{ employee_id: E.CREW, date: "2029-02-10", requested_code: "NS" }])]);
        const crew = (await tx(U.CREW, `select public.list_change_requests(null, $1::uuid) j`, [FEB])).rows[0].j;
        if (crew.length !== 1 || crew[0].items[0].employee_id !== E.CREW) throw new Error(JSON.stringify(crew));
        const orphan = (await tx(U.ORPHAN, `select public.list_change_requests(null, $1::uuid) j`, [FEB])).rows[0].j;
        if (orphan.some((r) => r.items.some((i) => i.employee_id !== E.ORPHAN))) throw new Error("leak");
        const pend = (await detail(U.CREW)).pending_changes;
        if (pend.length !== 1) throw new Error(`pending_changes ${pend.length}`);
        await expectError(() => tx(U.NOBODY, `select public.list_change_requests(null, null)`),
            "PT403", /No employee profile linked/);
    });

    await step("a proposal may take annual leave below zero; approved requests count in what it leaves", async () => {
        // Bintang joined 1 Jan 2029: two days accrued by 28 Feb, both spent by
        // an approved request in January. The roster has no AL cells at all.
        await db.exec(`insert into public.leave_requests
            (id, employee_id, leave_type, start_date, end_date, days_requested, status)
            values ('5cf00000-0000-0000-0000-000000000001','${E.OFFICE}','annual',
                    '2029-01-10','2029-01-11', 2, 'approved')`);
        const w = (await detail(DIRECTOR)).working_days.find((x) => x.employee_id === E.OFFICE);
        if (Number(w.annual_leave_days) !== 0) throw new Error(`balance ${w.annual_leave_days}`);
        const own = (await tx(U.OFFICE, `select public.propose_shift_changes($1::uuid, $2::jsonb, null) j`, [FEB,
            JSON.stringify([{ employee_id: E.OFFICE, date: "2029-02-05", requested_code: "AL" }])])).rows[0].j;
        if (own.status !== "pending" || own.annual_after.length !== 0) throw new Error(JSON.stringify(own));
        const seen = (await tx(DIRECTOR, `select public.list_change_requests('pending', $1::uuid) j`, [FEB]))
            .rows[0].j.find((r) => r.id === own.id).annual_after;
        if (seen.length !== 1 || seen[0].balance !== -1 || seen[0].as_at !== "2029-02-28")
            throw new Error(JSON.stringify(seen));
    });

    await step("review: approve and reject the same item is a 422; unknown ids are named", async () => {
        const req = (await tx(U.ORPHAN, `select public.list_change_requests('pending', $1::uuid) j`, [FEB])).rows[0].j[0];
        const item = req.items[0].id;
        await expectError(() => tx(DIRECTOR,
            `select public.review_shift_change($1::uuid, array[$2::uuid], array[$2::uuid], null)`, [req.id, item]),
            "PT422", /both approved and rejected/);
        const stray = "5c999999-0000-0000-0000-000000000000";
        await expectError(() => tx(DIRECTOR,
            `select public.review_shift_change($1::uuid, array[$2::uuid], null, null)`, [req.id, stray]),
            "P0001", new RegExp(`not pending in this proposal: \\['${stray}'\\]`));
        const ok = await tx(DIRECTOR, `select public.review_shift_change($1::uuid, null, null, null) j`, [req.id]);
        if (ok.rows[0].j.status !== "approved") throw new Error(ok.rows[0].j.status);
    });

    // --- the rotation generator ------------------------------------------
    const pattern = JSON.stringify([
        { shift_code: "DS", days: 4 }, { shift_code: "NS", days: 4 }, { shift_code: "B", days: 4 },
    ]);
    const codes = async (emp, from, to) =>
        (await db.query(`select shift_code from public.shift_assignments
                          where employee_id = $1 and date between $2 and $3 order by date`,
            [emp, from, to])).rows.map((r) => r.shift_code).join(",");

    await step("an employee cannot generate a pattern", async () => {
        await expectError(() => tx(U.CREW, `select public.schedules_apply_roster_pattern(
            array[$1::uuid], $2::jsonb, '2029-04-01', '2029-04-30')`, [E.CREW, pattern]),
            "PT403", /Admin only/);
    });

    await step("the generator resumes each person on the leg the roster left them on", async () => {
        // Lintang is three nights into a four-night block on 31 March.
        const r = await tx(DIRECTOR, `select public.schedules_apply_roster_pattern(
            array[$1::uuid], $2::jsonb, '2029-04-01', '2029-04-12') j`, [E.CREW, pattern]);
        if (r.rows[0].j.cells_written !== 12) throw new Error(JSON.stringify(r.rows[0].j));
        const got = await codes(E.CREW, "2029-04-01", "2029-04-12");
        if (got !== "NS,B,B,B,B,DS,DS,DS,DS,NS,NS,NS") throw new Error(got);
        const s = await db.query(`select name, status from public.work_schedules where start_date = '2029-04-01'`);
        if (s.rows[0]?.name !== "April 2029" || s.rows[0].status !== "draft") throw new Error("April not created");
    });

    await step("continue_rotation off restarts the cycle on the start date", async () => {
        await tx(DIRECTOR, `select public.schedules_apply_roster_pattern(
            array[$1::uuid], $2::jsonb, '2029-04-01', '2029-04-05', 0, true, true, false, false)`,
            [E.CREW, pattern]);
        const got = await codes(E.CREW, "2029-04-01", "2029-04-05");
        if (got !== "DS,DS,DS,DS,NS") throw new Error(got);
    });

    await step("office-day mode: weekdays only, weekends B, national holidays PH", async () => {
        await tx(DIRECTOR, `select public.schedules_create_public_holiday('2029-05-01', 'Hari Buruh', true)`);
        await tx(DIRECTOR, `select public.schedules_create_public_holiday('2029-05-02', 'Cuti Bersama Test', false)`);
        const r = await tx(DIRECTOR, `select public.schedules_apply_roster_pattern(
            array[$1::uuid], '[{"shift_code":"D","days":1}]'::jsonb, '2029-05-01', '2029-05-07',
            0, true, true, true, true) j`, [E.OFFICE]);
        if (r.rows[0].j.cells_written !== 7) throw new Error(JSON.stringify(r.rows[0].j));
        // Tue 1 PH, Wed 2 cuti bersama (a D), Thu, Fri, Sat B, Sun B, Mon D.
        const got = await codes(E.OFFICE, "2029-05-01", "2029-05-07");
        if (got !== "PH,D,D,D,B,B,D") throw new Error(got);
    });

    await step("a rotating crew keeps its shift on a holiday and earns the loading", async () => {
        await tx(DIRECTOR, `select public.schedules_apply_roster_pattern(
            array[$1::uuid], '[{"shift_code":"DS","days":1}]'::jsonb, '2029-05-01', '2029-05-03',
            0, true, true, false, false)`, [E.CREW]);
        const got = await codes(E.CREW, "2029-05-01", "2029-05-03");
        if (got !== "DS,DS,DS") throw new Error(got);
        const may = (await db.query(`select id from public.work_schedules where start_date = '2029-05-01'`)).rows[0].id;
        const w = (await detail(DIRECTOR, may)).working_days.find((x) => x.employee_id === E.CREW);
        if (w.public_holiday_loading !== 1) throw new Error(`loading ${w.public_holiday_loading}`);
    });

    await step("overwrite off skips cells that already hold a code", async () => {
        const r = await tx(DIRECTOR, `select public.schedules_apply_roster_pattern(
            array[$1::uuid], '[{"shift_code":"C","days":1}]'::jsonb, '2029-05-01', '2029-05-05',
            0, false, false, false, false) j`, [E.CREW]);
        const j = r.rows[0].j;
        if (j.cells_skipped !== 3 || j.cells_written !== 2) throw new Error(JSON.stringify(j));
    });

    // --- holiday calendar -------------------------------------------------
    await step("holiday calendar: admin only, clashes named, moved, removed", async () => {
        await expectError(() => tx(U.CREW, `select public.schedules_create_public_holiday('2029-08-17', 'X', true)`),
            "PT403", /^Only an administrator can change the holiday calendar\.$/);
        await expectError(() => tx(DIRECTOR, `select public.schedules_create_public_holiday('2029-05-01', 'Again', true)`),
            "PT409", /^Hari Buruh is already on 01 May 2029\.$/);
        const h = (await tx(DIRECTOR, `select public.schedules_create_public_holiday('2029-12-25', 'Natal', true) j`)).rows[0].j;
        const moved = (await tx(DIRECTOR, `select public.schedules_update_public_holiday($1::uuid, '{"date":"2029-12-26"}'::jsonb) j`, [h.id])).rows[0].j;
        if (moved.date !== "2029-12-26" || moved.name !== "Natal" || moved.is_national !== true)
            throw new Error(JSON.stringify(moved));
        await expectError(() => tx(DIRECTOR, `select public.schedules_update_public_holiday($1::uuid, '{"date":"2029-05-01"}'::jsonb)`, [h.id]),
            "PT409", /Hari Buruh is already on/);
        const year = (await tx(U.CREW, `select public.schedules_list_public_holidays(2029) j`)).rows[0].j;
        if (year.map((x) => x.date).join() !== "2029-05-01,2029-05-02,2029-12-26") throw new Error(JSON.stringify(year));
        await tx(DIRECTOR, `select public.schedules_delete_public_holiday($1::uuid)`, [h.id]);
        await expectError(() => tx(DIRECTOR, `select public.schedules_delete_public_holiday($1::uuid)`, [h.id]),
            "PT404", /^Not found$/);
        const log = await db.query(`select count(*)::int n from public.activity_logs
                                     where action like 'PUBLIC_HOLIDAY_%' and target_id = $1`, [h.id]);
        if (log.rows[0].n !== 3) throw new Error(`logged ${log.rows[0].n}`);
    });

    await step("a national holiday turns office days into PH, and back when it goes", async () => {
        // Friday 2 February 2029: Bintang (office) has D, Lintang (crew) DS.
        const code = async (emp) => (await db.query(
            `select shift_code from public.shift_assignments where employee_id = $1 and date = '2029-02-02'`,
            [emp])).rows[0].shift_code;
        await db.query(`delete from public.public_holidays where date = '2029-02-02'`);

        await db.query(`insert into public.public_holidays (id, date, name, is_national)
                        values (gen_random_uuid(), '2029-02-02', 'Test Day', false)`);
        if (await code(E.OFFICE) !== "D") throw new Error("cuti bersama changed the roster");

        await db.query(`update public.public_holidays set is_national = true where date = '2029-02-02'`);
        if (await code(E.OFFICE) !== "PH") throw new Error("office day not made PH");
        if (await code(E.CREW) !== "DS") throw new Error("the crew was touched");

        // Management asks Bintang in: set by hand, and it stays.
        await db.query(`update public.shift_assignments set shift_code = 'D'
                         where employee_id = $1 and date = '2029-02-02'`, [E.OFFICE]);
        await db.query(`update public.public_holidays set name = 'Renamed' where date = '2029-02-02'`);
        if (await code(E.OFFICE) !== "D") throw new Error("a rename re-applied the holiday");
        await db.query(`update public.shift_assignments set shift_code = 'PH'
                         where employee_id = $1 and date = '2029-02-02'`, [E.OFFICE]);

        await db.query(`delete from public.public_holidays where date = '2029-02-02'`);
        if (await code(E.OFFICE) !== "D") throw new Error("PH not reverted to D");
        if (await code(E.CREW) !== "DS") throw new Error("the crew was touched on removal");
    });

    // --- shift codes ------------------------------------------------------
    // 20261010000100_shift_codes.sql: the table is the one list of codes.
    const setActive = (code, active) =>
        db.query(`update public.shift_codes set active = $2 where code = $1`, [code, active]);

    await step("shift codes: the fourteen, six of them system codes", async () => {
        const r = await db.query(`select code, is_system, active from public.shift_codes order by sort_order`);
        const codes = r.rows.map((x) => x.code).join();
        if (codes !== "DS,NS,C,D,B,AL,SL,DL,SP,PH,O,TW,ST,T") throw new Error(codes);
        const system = r.rows.filter((x) => x.is_system).map((x) => x.code).sort().join();
        if (system !== "AL,B,D,DS,NS,PH") throw new Error(system);
        if (r.rows.some((x) => !x.active)) throw new Error("a code starts inactive");
    });

    await step("shift codes: a cell cannot hold an unknown code; a code in use is not renamed or deleted", async () => {
        await expectError(() => db.query(`insert into public.shift_assignments (id, schedule_id, employee_id, date, shift_code)
                                          values (gen_random_uuid(), $1, $2, '2029-06-20', 'XX')`, [DRAFT, E.CREW]),
            "23503");
        await expectError(() => db.query(`delete from public.shift_codes where code = 'DS'`), "23001");
        await expectError(() => db.query(`update public.shift_codes set code = 'DX' where code = 'DS'`), "23001");
    });

    await step("shift codes: a system code cannot be made inactive", async () => {
        for (const c of ["DS", "NS", "D", "B", "AL", "PH"]) {
            await expectError(() => setActive(c, false), "23514");
        }
    });

    await step("shift codes: SP is set on a cell; an unknown or inactive code is refused", async () => {
        const cell = (c) => tx(DIRECTOR, `select public.set_schedule_cell($1::uuid, $2::uuid, '2029-06-21', $3)`,
            [DRAFT, E.CREW, c]);
        await cell("SP");
        const r = await db.query(`select shift_code from public.shift_assignments
                                   where schedule_id = $1 and employee_id = $2 and date = '2029-06-21'`, [DRAFT, E.CREW]);
        if (r.rows[0]?.shift_code !== "SP") throw new Error(`cell is ${r.rows[0]?.shift_code}`);
        await expectError(() => cell("XX"), "PT422", /^shift_code: 'XX' is not a shift code$/);
        await setActive("T", false);
        try {
            await expectError(() => cell("T"), "PT422", /^shift_code: 'T' is not a shift code$/);
        } finally {
            await setActive("T", true);
        }
        await cell(null);
    });

    await step("shift codes: an inactive code is refused everywhere a code is set, and still shown", async () => {
        // An existing T cell, then T goes inactive.
        await tx(DIRECTOR, `select public.set_schedule_cell($1::uuid, $2::uuid, '2029-06-22', 'T')`, [DRAFT, E.CREW]);
        await setActive("T", false);
        try {
            await expectError(() => tx(DIRECTOR, `select public.save_schedule_assignments($1::uuid, $2::jsonb)`, [DRAFT,
                JSON.stringify([{ employee_id: E.CREW, date: "2029-06-23", shift_code: "T" }])]),
                "PT422", /not a shift code: T/);
            await expectError(() => tx(U.CREW, `select public.propose_shift_changes($1::uuid, $2::jsonb, null)`, [FEB,
                JSON.stringify([{ employee_id: E.CREW, date: "2029-02-03", requested_code: "T" }])]),
                "PT422");
            await expectError(() => tx(DIRECTOR, `select public.schedules_apply_roster_pattern(
                array[$1::uuid], '[{"shift_code":"T","days":1}]'::jsonb, '2029-06-24', '2029-06-25',
                0, true, false, false, false)`, [E.CREW]),
                "PT422", /each block needs a shift code/);

            const d = (await tx(DIRECTOR, `select public.get_schedule_detail($1::uuid) j`, [DRAFT])).rows[0].j;
            const kept = d.assignments.find((a) => a.employee_id === E.CREW && a.date === "2029-06-22");
            if (kept?.shift_code !== "T") throw new Error(`cell shows ${kept?.shift_code}`);
        } finally {
            await setActive("T", true);
        }
        await tx(DIRECTOR, `select public.set_schedule_cell($1::uuid, $2::uuid, '2029-06-22', null)`, [DRAFT, E.CREW]);
    });

    await step("shift codes: signed-in users read them, nobody writes them through the API, anon sees nothing", async () => {
        const r = await tx(U.CREW, `select count(*)::int n from public.shift_codes`);
        if (r.rows[0].n !== 14) throw new Error(`employee read ${r.rows[0].n}`);
        await expectError(() => tx(DIRECTOR, `insert into public.shift_codes (code, label, bg, fg, sort_order)
                                              values ('ZZ', 'Z', '#000000', '#FFFFFF', 99)`), "42501");
        await expectError(() => tx(DIRECTOR, `update public.shift_codes set label = 'Changed' where code = 'C'`), "42501");
        await expectError(() => tx(DIRECTOR, `delete from public.shift_codes where code = 'C'`), "42501");
        const c = await db.query(`select label from public.shift_codes where code = 'C'`);
        if (c.rows[0].label !== "Cross") throw new Error(`label ${c.rows[0].label}`);

        await db.exec("begin");
        try {
            await db.exec("set local role anon");
            await expectError(() => db.query(`select 1 from public.shift_codes`), "42501");
        } finally {
            await db.exec("rollback");
        }
    });

    await step("shift codes: the migration stops on a roster holding an unknown code, naming it", async () => {
        const sql = readFileSync(new URL("../../migrations/20261010000100_shift_codes.sql", import.meta.url), "utf8");
        await db.exec(`alter table public.shift_assignments drop constraint fk_shift_assignments_shift_code`);
        await db.query(`insert into public.shift_assignments (id, schedule_id, employee_id, date, shift_code)
                        values (gen_random_uuid(), $1, $2, '2029-06-26', 'ZZ')`, [DRAFT, E.CREW]);
        try {
            await expectError(() => db.exec(sql), null, /holds codes that are not shift codes: 'ZZ'/);
            await db.exec("rollback");
        } finally {
            await db.query(`delete from public.shift_assignments where shift_code = 'ZZ'`);
            await db.exec(sql);
        }
        const fk = await db.query(`select 1 from pg_constraint where conname = 'fk_shift_assignments_shift_code'`);
        if (fk.rows.length !== 1) throw new Error("the foreign key was not restored");
    });
};
