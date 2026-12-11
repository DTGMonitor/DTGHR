import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import {
    scheduleService,
    type ShiftChangeReview,
} from "@/services/scheduleService";
// The grid needs a name and a work pattern, not an employee record.
import type { ScheduleEmployee } from "@/types/schedule";
import {
    ScheduleStatus,
    ShiftChangeStatus,
    SystemShiftCode,
    type LeaveEditEffect,
    type ShiftChangeItem,
    type ShiftCode,
    type ShiftChangeRequest,
    type WorkingDaysSummary,
    type WorkSchedule,
    type WorkScheduleDetail,
} from "@/types/schedule";
import RosterGrid, { type DayColumn } from "@/components/schedules/RosterGrid";
import CellEditor from "@/components/schedules/CellEditor";
import ShiftLegend from "@/components/schedules/ShiftLegend";
import ApprovalsPanel from "@/components/schedules/ApprovalsPanel";
import RosterPatternModal from "@/components/schedules/RosterPatternModal";
import { isoDate } from "@/lib/dates";
import { useShiftCodes } from "@/lib/useShiftCodes";

/* ------------------------------------------------------------------ */
/*  Helpers                                                           */
/* ------------------------------------------------------------------ */

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function errorMessage(err: unknown, fallback: string): string {
    const detail = (err as { response?: { data?: { detail?: unknown } } })?.response
        ?.data?.detail;
    return typeof detail === "string" ? detail : fallback;
}

interface OpenCell {
    employeeId: string;
    iso: string;
    rect: DOMRect;
    /** Set while the edit waits for a yes, because it affects leave. */
    asking?: { code: ShiftCode | null; effects: LeaveEditEffect[] };
}

/* ------------------------------------------------------------------ */
/*  Page                                                              */
/* ------------------------------------------------------------------ */

export default function SchedulesPage() {
    const { user } = useAuth();
    const isAdmin = user?.is_superuser ?? false;
    const { rowOf } = useShiftCodes();

    const [schedules, setSchedules] = useState<WorkSchedule[]>([]);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [detail, setDetail] = useState<WorkScheduleDetail | null>(null);
    const [employees, setEmployees] = useState<ScheduleEmployee[]>([]);
    /* Administrators: who has been taken off the roster. */
    const [hiddenRows, setHiddenRows] = useState<{ id: string; first_name: string; last_name: string }[]>([]);
    const [inbox, setInbox] = useState<ShiftChangeRequest[]>([]);

    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [busyRequestId, setBusyRequestId] = useState<string | null>(null);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");

    /**
     * Edits made in this sitting but not yet sent. A roster edit is a session,
     * so they collect here and go up as one proposal rather than one request
     * per day. `null` in the map means "clear this day".
     */
    const [staged, setStaged] = useState<Map<string, ShiftCode | null>>(new Map());
    const [proposalReason, setProposalReason] = useState("");

    const [openCell, setOpenCell] = useState<OpenCell | null>(null);
    /** A review that affects leave, held until it is confirmed or left. */
    const [askingReview, setAskingReview] = useState<{
        requestId: string;
        review: ShiftChangeReview;
        effects: LeaveEditEffect[];
    } | null>(null);
    const [showApprovals, setShowApprovals] = useState(false);
    const [showPattern, setShowPattern] = useState(false);
    const [showCreate, setShowCreate] = useState(false);
    const [newSchedule, setNewSchedule] = useState({ name: "", start: "", end: "" });

    const didAutoSelect = useRef(false);

    /* -------------------------------------------------------------- */
    /*  Which employee row belongs to the signed-in user               */
    /* -------------------------------------------------------------- */

    // The session carries the linked employee id, so there is no need to match
    // on the email address -- which also stopped working once this list became
    // names only. A direct link beats a string comparison on an address that
    // HR may correct at any time.
    const myEmployeeId = user?.employee_id ?? null;

    /* -------------------------------------------------------------- */
    /*  Loaders                                                        */
    /* -------------------------------------------------------------- */

    const loadSchedules = useCallback(async () => {
        const res = await scheduleService.list({ page: 1, page_size: 100 });
        setSchedules(res.data.items);
        return res.data.items;
    }, []);

    const loadInbox = useCallback(async () => {
        try {
            const res = await scheduleService.listChangeRequests({
                status: ShiftChangeStatus.PENDING,
            });
            setInbox(res.data);
        } catch {
            // A user with no employee profile has no queue — not worth an error.
            setInbox([]);
        }
    }, []);

    const loadDetail = useCallback(async (id: string) => {
        const res = await scheduleService.get(id);
        setDetail(res.data);
    }, []);

    // Initial load: schedules + employees, then open the most recent month.
    useEffect(() => {
        let cancelled = false;
        (async () => {
            setLoading(true);
            try {
                const [items, empRes] = await Promise.all([
                    loadSchedules(),
                    // Not the staff directory -- that is management's. This is
                    // scoped by the same rule as the schedule itself.
                    scheduleService.visibleEmployees(),
                ]);
                if (cancelled) return;
                setEmployees(empRes.data);
                // A nicety for administrators: never the reason the roster fails to load.
                if (isAdmin) {
                    scheduleService
                        .hiddenEmployees()
                        .then((hid) => !cancelled && setHiddenRows(hid.data))
                        .catch(() => undefined);
                }

                const newest = items[0];
                if (!didAutoSelect.current && newest) {
                    didAutoSelect.current = true;
                    // Prefer the month containing today, else the newest.
                    const today = isoDate(new Date());
                    const current = items.find(
                        (s) => s.start_date <= today && today <= s.end_date,
                    );
                    setSelectedId((current ?? newest).id);
                }
            } catch (err) {
                if (!cancelled) setError(errorMessage(err, "Failed to load schedules."));
            } finally {
                if (!cancelled) setLoading(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [loadSchedules]);

    useEffect(() => {
        loadInbox();
    }, [loadInbox]);

    useEffect(() => {
        if (!selectedId) return;
        let cancelled = false;
        (async () => {
            try {
                const res = await scheduleService.get(selectedId);
                if (!cancelled) setDetail(res.data);
            } catch (err) {
                if (!cancelled)
                    setError(errorMessage(err, "Failed to load this month's roster."));
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [selectedId]);

    /* -------------------------------------------------------------- */
    /*  Derived grid data                                              */
    /* -------------------------------------------------------------- */

    const days = useMemo<DayColumn[]>(() => {
        if (!detail) return [];
        const holidaysByDate = new Map(detail.holidays.map((h) => [h.date, h]));
        const out: DayColumn[] = [];
        const cursor = new Date(`${detail.start_date}T00:00:00`);
        const last = new Date(`${detail.end_date}T00:00:00`);
        while (cursor <= last) {
            const iso = isoDate(cursor);
            const weekday = cursor.getDay();
            out.push({
                iso,
                dayNumber: cursor.getDate(),
                dayName: DAY_NAMES[weekday] ?? "",
                isWeekend: weekday === 0 || weekday === 6,
                holiday: holidaysByDate.get(iso) ?? null,
            });
            cursor.setDate(cursor.getDate() + 1);
        }
        return out;
    }, [detail]);

    const codes = useMemo(() => {
        const map = new Map<string, ShiftCode>();
        detail?.assignments.forEach((a) =>
            map.set(`${a.employee_id}|${a.date}`, a.shift_code),
        );
        return map;
    }, [detail]);

    /** Flattened from the open proposals: every day still awaiting review. */
    const pending = useMemo(() => {
        const map = new Map<string, ShiftChangeItem>();
        detail?.pending_changes.forEach((proposal) =>
            proposal.items.forEach((item) => {
                if (item.status === ShiftChangeStatus.PENDING) {
                    map.set(`${item.employee_id}|${item.date}`, item);
                }
            }),
        );
        return map;
    }, [detail]);

    const totals = useMemo(() => {
        const map = new Map<string, WorkingDaysSummary>();
        detail?.working_days.forEach((w) => map.set(w.employee_id, w));
        return map;
    }, [detail]);

    /**
     * Which work pattern each row belongs to, from the schedule response.
     *
     * The server already filters the schedule to what this user may see, so
     * this map is also the authority on which rows to render at all.
     */
    const patternById = useMemo(() => {
        const map = new Map<string, string>();
        for (const row of detail?.working_days ?? []) {
            if (row.work_pattern) map.set(row.employee_id, row.work_pattern);
        }
        return map;
    }, [detail]);

    /**
     * Rows to draw.
     *
     * Staff are sent the roster of their own work pattern, a back-up engineer
     * and the crew each other's in a month the engineer covers, and Management
     * both groups (20261204000100). The name list is not by month -- the crew's
     * always carries the back-up engineers -- and a colleague with no cells
     * this month would be an empty row, so staff see only the people the month
     * actually has. Administrators still see everybody, including people with
     * no cells yet, so they can fill them in.
     */
    const visibleEmployees = useMemo(() => {
        if (!detail) return employees;
        if (isAdmin) return employees;
        const allowed = new Set([
            ...detail.assignments.map((a) => a.employee_id),
            ...patternById.keys(),
        ]);
        return employees.filter((e) => allowed.has(e.id));
    }, [employees, detail, isAdmin, patternById]);

    /**
     * Roster crew first, then office staff, each alphabetical. Grouping the two
     * keeps a flat "D" row from sitting between two rotating ones, which is how
     * the workbook reads too.
     */
    const orderedEmployees = useMemo(() => {
        if (!detail) return visibleEmployees;
        const rostered = new Set(detail.assignments.map((a) => a.employee_id));
        const rank = (id: string) => (patternById.get(id) === "roster" ? 0 : 1);
        return [...visibleEmployees].sort((a, b) => {
            const byPattern = rank(a.id) - rank(b.id);
            if (byPattern !== 0) return byPattern;
            const byRostered = Number(rostered.has(b.id)) - Number(rostered.has(a.id));
            if (byRostered !== 0) return byRostered;
            return `${a.first_name} ${a.last_name}`.localeCompare(
                `${b.first_name} ${b.last_name}`,
            );
        });
    }, [visibleEmployees, detail, patternById]);

    /**
     * Back-up engineers holding a shift this month: the database's own test
     * for who is on the crew's roster for it. Their row is office-day, and the
     * only kind of office-day row the crew is shown, so the caption names it.
     */
    const coveringIds = useMemo(() => {
        const backups = new Set(
            employees.filter((e) => e.is_backup_engineer).map((e) => e.id),
        );
        const covering = new Set<string>();
        for (const a of detail?.assignments ?? []) {
            if (backups.has(a.employee_id) && rowOf(a.shift_code)?.is_field_day) {
                covering.add(a.employee_id);
            }
        }
        return covering;
    }, [employees, detail, rowOf]);

    /** What this user is actually looking at, for the caption above the grid. */
    const viewSummary = useMemo(() => {
        const counts = { roster: 0, office_day: 0, backup: 0 };
        for (const e of orderedEmployees) {
            const p = patternById.get(e.id);
            if (p === "roster") counts.roster += 1;
            else if (p === "office_day" && coveringIds.has(e.id)) counts.backup += 1;
            else if (p === "office_day") counts.office_day += 1;
        }
        const parts: string[] = [];
        if (counts.roster) parts.push(`Roster · ${counts.roster}`);
        if (counts.office_day) parts.push(`Office day · ${counts.office_day}`);
        if (counts.backup) parts.push(`Back-up · ${counts.backup}`);
        return parts.join("   ");
    }, [orderedEmployees, patternById, coveringIds]);

    const monthHolidays = detail?.holidays ?? [];

    /**
     * What the staged edits would cost in annual leave, netted against any AL
     * day the same edit gives back. Going below zero is allowed; this says
     * so before the user submits, and whoever reviews it decides.
     */
    const stagedLeave = useMemo(() => {
        if (!myEmployeeId || staged.size === 0) return null;
        let net = 0;
        for (const [key, code] of staged) {
            const [employeeId, iso] = key.split("|") as [string, string];
            if (employeeId !== myEmployeeId) continue;
            if (code === SystemShiftCode.AL) net += 1;
            if (codes.get(`${employeeId}|${iso}`) === SystemShiftCode.AL) net -= 1;
        }
        const balance = totals.get(myEmployeeId)?.annual_leave_days ?? 0;
        return { net, remaining: balance - net };
    }, [staged, codes, totals, myEmployeeId]);

    /* -------------------------------------------------------------- */
    /*  Cell editing                                                   */
    /* -------------------------------------------------------------- */

    const isCellEditable = useCallback(
        (employeeId: string) => isAdmin || employeeId === myEmployeeId,
        [isAdmin, myEmployeeId],
    );

    const refreshAfterWrite = useCallback(async () => {
        if (selectedId) await loadDetail(selectedId);
        await loadInbox();
    }, [selectedId, loadDetail, loadInbox]);

    /**
     * Write the open cell, asking first when the edit takes a day off approved
     * leave or moves an annual balance. The database works out the effect; it
     * is only asked when there can be one, so an ordinary edit costs nothing.
     */
    const applyCell = async (code: ShiftCode | null, confirmed = false) => {
        if (!openCell || !selectedId) return;
        const { employeeId, iso } = openCell;
        const current = codes.get(`${employeeId}|${iso}`) ?? null;
        const mayAffectLeave =
            code === SystemShiftCode.AL ||
            current === SystemShiftCode.AL ||
            (detail?.leaves ?? []).some(
                (l) => l.employee_id === employeeId && l.start_date <= iso && iso <= l.end_date,
            );
        setBusy(true);
        setError("");
        try {
            if (mayAffectLeave && !confirmed) {
                const { data: effects } = await scheduleService.editEffect(selectedId, [
                    { employee_id: employeeId, date: iso, shift_code: code },
                ]);
                if (effects.length > 0) {
                    // Closed or moved on meanwhile: that was going back.
                    setOpenCell((open) =>
                        open?.employeeId === employeeId && open.iso === iso
                            ? { ...open, asking: { code, effects } }
                            : open,
                    );
                    return;
                }
            }
            await scheduleService.setCell(selectedId, {
                employee_id: openCell.employeeId,
                date: openCell.iso,
                shift_code: code,
            });
            setOpenCell(null);
            await refreshAfterWrite();
        } catch (err) {
            setError(errorMessage(err, "Failed to update that day."));
        } finally {
            setBusy(false);
        }
    };

    /* ---- staging (regular users) ---- */

    const stageCell = (code: ShiftCode | null) => {
        if (!openCell) return;
        const key = `${openCell.employeeId}|${openCell.iso}`;
        setStaged((prev) => new Map(prev).set(key, code));
    };

    const unstageCell = () => {
        if (!openCell) return;
        const key = `${openCell.employeeId}|${openCell.iso}`;
        setStaged((prev) => {
            const next = new Map(prev);
            next.delete(key);
            return next;
        });
    };

    const discardStaged = () => {
        setStaged(new Map());
        setProposalReason("");
    };

    /** Send the whole sitting as one proposal. */
    const submitProposal = async () => {
        if (!selectedId || staged.size === 0) return;
        setBusy(true);
        setError("");
        try {
            const items = [...staged.entries()].map(([key, code]) => {
                const [employee_id, date] = key.split("|") as [string, string];
                return { employee_id, date, requested_code: code };
            });
            const { data } = await scheduleService.proposeChange(selectedId, {
                items,
                reason: proposalReason.trim() || null,
            });
            discardStaged();
            setNotice(
                `Proposal sent: ${data.items.length} day` +
                `${data.items.length === 1 ? "" : "s"} awaiting approval.`,
            );
            await refreshAfterWrite();
        } catch (err) {
            setError(errorMessage(err, "Failed to send that proposal."));
        } finally {
            setBusy(false);
        }
    };

    /* ---- review (superusers) ---- */

    const withdrawChange = async (requestId: string) => {
        setBusyRequestId(requestId);
        setError("");
        try {
            await scheduleService.cancelChange(requestId);
            setOpenCell(null);
            await refreshAfterWrite();
        } catch (err) {
            setError(errorMessage(err, "Failed to withdraw that proposal."));
        } finally {
            setBusyRequestId(null);
        }
    };

    const reviewChange = async (
        requestId: string,
        review: ShiftChangeReview,
        confirmed = false,
    ) => {
        setBusyRequestId(requestId);
        setError("");
        try {
            // The days being approved, asked about as one edit: moving an AL
            // day is a day back and a day taken.
            const request = inbox.find((r) => r.id === requestId);
            const approving = new Set(review.approved_item_ids ?? []);
            const items = (request?.items ?? [])
                .filter((i) => approving.has(i.id))
                .map((i) => ({
                    employee_id: i.employee_id,
                    date: i.date,
                    shift_code: i.requested_code,
                }));
            if (!confirmed && request && items.length > 0) {
                const { data: effects } = await scheduleService.editEffect(
                    request.schedule_id,
                    items,
                );
                if (effects.length > 0) {
                    setAskingReview({ requestId, review, effects });
                    return;
                }
            }
            setAskingReview(null);
            const { data } = await scheduleService.reviewChange(requestId, review);
            const approved = data.items.filter(
                (i) => i.status === ShiftChangeStatus.APPROVED,
            ).length;
            const rejected = data.items.filter(
                (i) => i.status === ShiftChangeStatus.REJECTED,
            ).length;
            setNotice(`Reviewed: ${approved} day(s) applied, ${rejected} rejected.`);
            await refreshAfterWrite();
        } catch (err) {
            setError(errorMessage(err, "Failed to review that proposal."));
        } finally {
            setBusyRequestId(null);
        }
    };

    /* -------------------------------------------------------------- */
    /*  Schedule-level actions                                         */
    /* -------------------------------------------------------------- */

    const togglePublish = async () => {
        if (!detail) return;
        setBusy(true);
        setError("");
        try {
            if (detail.status === ScheduleStatus.DRAFT)
                await scheduleService.publish(detail.id);
            else await scheduleService.unpublish(detail.id);
            await loadSchedules();
            await loadDetail(detail.id);
        } catch (err) {
            setError(errorMessage(err, "Failed to change the publish status."));
        } finally {
            setBusy(false);
        }
    };

    /* A row on or off the roster, then the names and hidden list again. */
    const setOnRoster = async (employeeId: string, onRoster: boolean) => {
        setBusy(true);
        setError("");
        try {
            await scheduleService.setOnRoster(employeeId, onRoster);
            const [emp, hid] = await Promise.all([
                scheduleService.visibleEmployees(),
                scheduleService.hiddenEmployees(),
            ]);
            setEmployees(emp.data);
            setHiddenRows(hid.data);
            if (onRoster && detail) {
                await scheduleService.fillOfficeDays(detail.id);
                await loadDetail(detail.id);
            }
        } catch (err) {
            setError(errorMessage(err, "Could not change that row."));
        } finally {
            setBusy(false);
        }
    };

    /* Office-day staff whose row in this period is empty get the office pattern. */
    const fillOfficeDays = async () => {
        if (!detail) return;
        setBusy(true);
        setError("");
        try {
            const res = await scheduleService.fillOfficeDays(detail.id);
            await loadDetail(detail.id);
            setNotice(
                res.data.filled > 0
                    ? `Filled ${res.data.filled} office day${res.data.filled === 1 ? "" : "s"}.`
                    : "Every office-day row in this period already has days.",
            );
        } catch (err) {
            setError(errorMessage(err, "Could not fill the office days."));
        } finally {
            setBusy(false);
        }
    };

    const createSchedule = async () => {
        const { name, start, end } = newSchedule;
        if (!name || !start || !end) return;
        setBusy(true);
        setError("");
        try {
            const res = await scheduleService.create({
                name,
                start_date: start,
                end_date: end,
            });
            setShowCreate(false);
            setNewSchedule({ name: "", start: "", end: "" });
            await loadSchedules();
            setSelectedId(res.data.id);
        } catch (err) {
            setError(errorMessage(err, "Failed to create that period."));
        } finally {
            setBusy(false);
        }
    };

    const deleteSchedule = async () => {
        if (!detail) return;
        if (!confirm(`Delete "${detail.name}" and all of its shifts?`)) return;
        setBusy(true);
        try {
            await scheduleService.delete(detail.id);
            const items = await loadSchedules();
            setSelectedId(items[0]?.id ?? null);
            setDetail(null);
        } catch (err) {
            setError(errorMessage(err, "Failed to delete that period."));
        } finally {
            setBusy(false);
        }
    };

    /* -------------------------------------------------------------- */
    /*  Month navigation                                               */
    /* -------------------------------------------------------------- */

    // Schedules arrive newest-first; oldest-first reads better in a month picker.
    const chronological = useMemo(
        () => [...schedules].sort((a, b) => a.start_date.localeCompare(b.start_date)),
        [schedules],
    );
    const currentIndex = chronological.findIndex((s) => s.id === selectedId);

    const step = (delta: number) => {
        const next = chronological[currentIndex + delta];
        if (next) {
            setOpenCell(null);
            discardStaged();
            setSelectedId(next.id);
        }
    };

    /* -------------------------------------------------------------- */
    /*  Render                                                         */
    /* -------------------------------------------------------------- */

    if (loading) {
        return (
            <div className="flex h-64 items-center justify-center">
                <div className="h-8 w-8 animate-spin rounded-full border-4 border-signal border-t-transparent" />
            </div>
        );
    }

    const openCellKey = openCell ? `${openCell.employeeId}|${openCell.iso}` : null;
    const openCellEmployee = openCell
        ? employees.find((e) => e.id === openCell.employeeId)
        : undefined;

    return (
        <div className="space-y-5">
            {/* ---- Header ---- */}
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h1 className="text-2xl font-bold tracking-tight text-paper">
                        Employee absence schedule
                    </h1>
                    <p className="mt-1 text-sm text-paper-soft">
                        {isAdmin
                            ? "Edit any cell, generate a default rotation, and approve requested changes."
                            : "Edit any day on your own row, then submit the lot as one proposal."}
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <button
                        onClick={() => setShowApprovals((v) => !v)}
                        className="relative rounded-xl border border-white/10 px-3.5 py-2 text-sm font-medium text-paper-soft transition hover:bg-white/5"
                    >
                        {isAdmin ? "Approvals" : "My requests"}
                        {inbox.length > 0 && (
                            <span className="ml-2 rounded-full bg-gold/20 px-1.5 py-0.5 text-[11px] font-semibold text-gold">
                                {inbox.length}
                            </span>
                        )}
                    </button>
                    {isAdmin && (
                        <>
                            <button
                                onClick={() => setShowPattern(true)}
                                className="rounded-xl border border-white/10 px-3.5 py-2 text-sm font-medium text-paper-soft transition hover:bg-white/5"
                            >
                                Default roster
                            </button>
                            <button
                                onClick={() => setShowCreate(true)}
                                className="rounded-xl bg-signal px-4 py-2 text-sm font-semibold text-paper transition-all "
                            >
                                + New period
                            </button>
                        </>
                    )}
                </div>
            </div>

            {error && (
                <div className="flex items-start justify-between gap-3 rounded-xl border border-danger/20 bg-danger/10 px-4 py-3 text-sm text-danger">
                    <span>{error}</span>
                    <button onClick={() => setError("")} className="text-danger">
                        ✕
                    </button>
                </div>
            )}
            {notice && (
                <div className="flex items-start justify-between gap-3 rounded-xl border border-signal/20 bg-signal/10 px-4 py-3 text-sm text-signal">
                    <span>{notice}</span>
                    <button onClick={() => setNotice("")} className="text-signal">
                        ✕
                    </button>
                </div>
            )}

            {showApprovals && (
                <ApprovalsPanel
                    requests={inbox}
                    canReview={isAdmin}
                    busyId={busyRequestId}
                    asking={askingReview}
                    onConfirm={() => {
                        if (askingReview)
                            void reviewChange(askingReview.requestId, askingReview.review, true);
                    }}
                    onBack={() => setAskingReview(null)}
                    onReview={(id, review) => void reviewChange(id, review)}
                    onWithdraw={withdrawChange}
                    onClose={() => setShowApprovals(false)}
                />
            )}

            {/* ---- Calendar ---- */}
            {schedules.length === 0 ? (
                <p className="rounded-2xl border border-white/10 bg-surface/50 px-5 py-10 text-center text-sm text-muted">
                    {isAdmin
                        ? "No schedule periods yet. Create one, or generate a default roster."
                        : "No published schedules available."}
                </p>
            ) : (
                <div className="rounded-2xl border border-white/10 bg-surface/50 backdrop-blur-xl">
                    {/* Month bar */}
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-5 py-3">
                        <div className="flex items-center gap-2">
                            <button
                                onClick={() => step(-1)}
                                disabled={currentIndex <= 0}
                                className="rounded-lg border border-white/10 px-2.5 py-1.5 text-sm text-paper-soft transition hover:bg-white/5 disabled:opacity-30"
                                title="Previous month"
                            >
                                ‹
                            </button>
                            <select
                                value={selectedId ?? ""}
                                onChange={(e) => {
                                    setOpenCell(null);
                                    discardStaged();
                                    setSelectedId(e.target.value);
                                }}
                                className="rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-sm font-semibold text-paper focus:border-signal/60 focus:outline-none"
                            >
                                {/* Newest first. The list runs to twenty-one
                                    months and opens on April 2025, so reaching
                                    the month you are actually working in meant
                                    scrolling past a year and a half of history.
                                    The ‹ › buttons still step in real time
                                    order, which is what they are for. */}
                                {[...chronological].reverse().map((s) => (
                                    <option key={s.id} value={s.id} className="bg-surface">
                                        {s.name}
                                    </option>
                                ))}
                            </select>
                            <button
                                onClick={() => step(1)}
                                disabled={
                                    currentIndex < 0 || currentIndex >= chronological.length - 1
                                }
                                className="rounded-lg border border-white/10 px-2.5 py-1.5 text-sm text-paper-soft transition hover:bg-white/5 disabled:opacity-30"
                                title="Next month"
                            >
                                ›
                            </button>

                            {detail && (
                                <span
                                    className={`dtg-chip ${detail.status === ScheduleStatus.PUBLISHED
                                        ? "border-signal/35 bg-signal/10 text-signal"
                                        : "border-gold/35 bg-gold/10 text-gold"
                                        }`}
                                >
                                    {detail.status === ScheduleStatus.PUBLISHED
                                        ? "Published"
                                        : "Draft"}
                                </span>
                            )}
                        </div>

                        {isAdmin && detail && (
                            <div className="flex items-center gap-2">
                                <button
                                    onClick={() => void fillOfficeDays()}
                                    disabled={busy}
                                    title="Office-day staff with an empty row in this period get D on weekdays, B at weekends and PH on national holidays. Back-up engineers and rows already drawn are left alone."
                                    className="rounded-lg border border-white/10 px-3 py-1.5 text-xs font-medium text-paper-soft transition hover:bg-white/5 disabled:opacity-50"
                                >
                                    Fill office days
                                </button>
                                <button
                                    onClick={togglePublish}
                                    disabled={busy}
                                    className="rounded-lg border border-white/10 px-3 py-1.5 text-xs font-medium text-paper-soft transition hover:bg-white/5 disabled:opacity-50"
                                >
                                    {detail.status === ScheduleStatus.PUBLISHED
                                        ? "Unpublish"
                                        : "Publish"}
                                </button>
                                <button
                                    onClick={deleteSchedule}
                                    disabled={busy}
                                    className="rounded-lg px-3 py-1.5 text-xs font-medium text-muted transition hover:bg-danger/20 hover:text-danger disabled:opacity-50"
                                >
                                    Delete
                                </button>
                            </div>
                        )}
                    </div>

                    {/* Legend */}
                    <div className="border-b border-white/10 px-5 py-3">
                        <ShiftLegend />
                    </div>

                    {/* Grid */}
                    {detail ? (
                        <div className="p-3">
                            {viewSummary && (
                                <p className="mb-2 px-1 font-mono text-micro text-muted">
                                    {viewSummary}
                                    {!isAdmin && "   · read-only"}
                                </p>
                            )}
                            <RosterGrid
                                employees={orderedEmployees}
                                days={days}
                                codes={codes}
                                pending={pending}
                                staged={staged}
                                totals={totals}
                                isCellEditable={isCellEditable}
                                activeCell={openCellKey}
                                onHide={isAdmin ? (id) => void setOnRoster(id, false) : undefined}
                                onCellClick={(employeeId, iso, rect) => {
                                    if (!isCellEditable(employeeId)) {
                                        setOpenCell(null);
                                        return;
                                    }
                                    setOpenCell({ employeeId, iso, rect });
                                }}
                            />
                        </div>
                    ) : (
                        <div className="flex h-40 items-center justify-center">
                            <div className="h-6 w-6 animate-spin rounded-full border-4 border-signal border-t-transparent" />
                        </div>
                    )}

                    {/* Public holidays in this month */}
                    {monthHolidays.length > 0 && (
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-white/10 px-5 py-3">
                            <span className="text-xs font-semibold text-paper-soft">
                                Public holidays
                            </span>
                            {monthHolidays.map((h) => (
                                <span key={h.id} className="text-[11px] text-paper-soft">
                                    <span
                                        className={`mr-1 inline-block h-2 w-2 rounded-full ${h.is_national ? "bg-signal" : "bg-signal/40"
                                            }`}
                                    />
                                    {new Date(`${h.date}T00:00:00`).getDate()} — {h.name}
                                    {!h.is_national && (
                                        <span className="text-muted"> (cuti bersama)</span>
                                    )}
                                </span>
                            ))}
                        </div>
                    )}

                    {/* Administrators: rows taken off the roster, and the way back. */}
                    {isAdmin && hiddenRows.length > 0 && (
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-white/10 px-5 py-3">
                            <span className="text-xs font-semibold text-paper-soft">Hidden from the roster</span>
                            {hiddenRows.map((h) => (
                                <span
                                    key={h.id}
                                    className="inline-flex items-center gap-1.5 rounded-full border border-white/10 py-0.5 pl-2.5 pr-1 text-[11px] text-paper-soft"
                                >
                                    {h.first_name} {h.last_name}
                                    <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() => void setOnRoster(h.id, true)}
                                        className="rounded-full px-1.5 text-[10px] font-semibold uppercase tracking-wide text-teal-200 hover:bg-white/10 disabled:opacity-50"
                                    >
                                        Show
                                    </button>
                                </span>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {/* ---- Staged edits: submit the sitting as one proposal ---- */}
            {staged.size > 0 && (
                <div className="sticky bottom-4 z-30 flex flex-wrap items-center gap-3 rounded-2xl border border-signal/40 bg-surface/95 px-5 py-3 shadow-2xl shadow-black/50 backdrop-blur-xl">
                    <span className="text-sm font-semibold text-paper">
                        {staged.size} day{staged.size === 1 ? "" : "s"} edited
                    </span>
                    <span className="hidden text-[11px] text-muted sm:inline">
                        Sent as a single proposal for approval
                    </span>
                    {stagedLeave !== null && (
                        <span
                            className={`text-[11px] font-medium ${stagedLeave.remaining < 0
                                ? "text-gold"
                                : "text-paper-soft"
                                }`}
                            title="Annual leave this proposal would use, against the balance"
                        >
                            {stagedLeave.net > 0
                                ? `${stagedLeave.net} leave day${stagedLeave.net === 1 ? "" : "s"}, `
                                : ""}
                            {stagedLeave.remaining < 0
                                ? `${Math.abs(stagedLeave.remaining).toFixed(1)} below zero - your approver decides`
                                : `${stagedLeave.remaining.toFixed(1)} left`}
                        </span>
                    )}

                    <input
                        value={proposalReason}
                        onChange={(e) => setProposalReason(e.target.value)}
                        placeholder="Reason (optional)"
                        maxLength={500}
                        className="min-w-[10rem] flex-1 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-paper placeholder-muted focus:border-signal/60 focus:outline-none"
                    />

                    <button
                        onClick={discardStaged}
                        disabled={busy}
                        className="rounded-lg border border-white/10 px-3 py-1.5 text-xs font-medium text-paper-soft transition hover:bg-white/5 disabled:opacity-50"
                    >
                        Discard
                    </button>
                    <button
                        onClick={submitProposal}
                        disabled={busy}
                        className="rounded-lg bg-signal px-4 py-1.5 text-xs font-semibold text-paper transition-all  disabled:opacity-50"
                    >
                        {busy ? "Sending..." : "Submit for approval"}
                    </button>
                </div>
            )}

            {/* ---- Cell editor ---- */}
            {openCell && openCellEmployee && (
                <CellEditor
                    anchor={openCell.rect}
                    employeeName={`${openCellEmployee.first_name} ${openCellEmployee.last_name}`}
                    date={openCell.iso}
                    currentCode={codes.get(openCellKey!) ?? null}
                    pending={pending.get(openCellKey!) ?? null}
                    staged={
                        staged.has(openCellKey!)
                            ? staged.get(openCellKey!) ?? null
                            : undefined
                    }
                    canApplyDirectly={isAdmin}
                    canEdit={isCellEditable(openCell.employeeId)}
                    busy={busy}
                    asking={openCell.asking ?? null}
                    onConfirm={() => {
                        if (openCell.asking) void applyCell(openCell.asking.code, true);
                    }}
                    onBack={() => setOpenCell({ ...openCell, asking: undefined })}
                    onApply={(code) => void applyCell(code)}
                    onStage={stageCell}
                    onUnstage={unstageCell}
                    onClose={() => setOpenCell(null)}
                />
            )}

            {/* ---- Default roster ---- */}
            {showPattern && (
                <RosterPatternModal
                    employees={employees}
                    defaultStart={detail?.start_date ?? isoDate(new Date())}
                    onClose={() => setShowPattern(false)}
                    onApplied={async (result) => {
                        setShowPattern(false);
                        setNotice(
                            `Rotation applied: ${result.cells_written} days written across ` +
                            `${result.schedules_touched} month(s)` +
                            (result.cells_skipped
                                ? `, ${result.cells_skipped} left as they were.`
                                : "."),
                        );
                        await loadSchedules();
                        if (selectedId) await loadDetail(selectedId);
                    }}
                />
            )}

            {/* ---- New period ---- */}
            {showCreate && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
                    <div className="w-full max-w-md rounded-2xl border border-white/10 bg-surface p-6 shadow-2xl">
                        <h2 className="mb-4 text-lg font-bold text-paper">
                            New schedule period
                        </h2>
                        <div className="space-y-3">
                            <div>
                                <label className="mb-1 block text-xs font-medium text-paper-soft">
                                    Name
                                </label>
                                <input
                                    value={newSchedule.name}
                                    onChange={(e) =>
                                        setNewSchedule((p) => ({ ...p, name: e.target.value }))
                                    }
                                    placeholder="January 2027"
                                    className="w-full rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm text-paper placeholder-muted focus:border-signal/60 focus:outline-none"
                                />
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="mb-1 block text-xs font-medium text-paper-soft">
                                        Starts
                                    </label>
                                    <input
                                        type="date"
                                        value={newSchedule.start}
                                        onChange={(e) =>
                                            setNewSchedule((p) => ({ ...p, start: e.target.value }))
                                        }
                                        className="w-full rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm text-paper focus:border-signal/60 focus:outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="mb-1 block text-xs font-medium text-paper-soft">
                                        Ends
                                    </label>
                                    <input
                                        type="date"
                                        value={newSchedule.end}
                                        min={newSchedule.start}
                                        onChange={(e) =>
                                            setNewSchedule((p) => ({ ...p, end: e.target.value }))
                                        }
                                        className="w-full rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm text-paper focus:border-signal/60 focus:outline-none"
                                    />
                                </div>
                            </div>
                        </div>
                        <div className="mt-6 flex justify-end gap-2">
                            <button
                                onClick={() => setShowCreate(false)}
                                className="rounded-xl border border-white/10 px-4 py-2.5 text-sm font-medium text-paper-soft transition hover:bg-white/5"
                            >
                                Cancel
                            </button>
                            <button
                                onClick={createSchedule}
                                disabled={busy}
                                className="rounded-xl bg-signal px-4 py-2.5 text-sm font-semibold text-paper transition-all disabled:opacity-50"
                            >
                                Create
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
