import { useEffect, useRef } from "react";
import { useShiftCodes } from "@/lib/useShiftCodes";
import type { LeaveEditEffect, ShiftChangeItem, ShiftCode } from "@/types/schedule";
import LeaveEditWarning from "./LeaveEditWarning";
import { ShiftChip } from "./ShiftLegend";

interface Props {
    employeeName: string;
    date: string;
    currentCode: ShiftCode | null;
    /** A day inside an already-submitted proposal, if this cell is in one. */
    pending: ShiftChangeItem | null;
    /** A local edit not yet submitted. `undefined` means nothing staged. */
    staged: ShiftCode | null | undefined;
    /** Superusers write straight through; everyone else stages an edit. */
    canApplyDirectly: boolean;
    /** Whether this user may touch this cell at all. */
    canEdit: boolean;
    busy: boolean;
    /** The edit affects leave: what it would do, until confirmed or left. */
    asking: { code: ShiftCode | null; effects: LeaveEditEffect[] } | null;
    onConfirm: () => void;
    onBack: () => void;
    onApply: (code: ShiftCode | null) => void;
    onStage: (code: ShiftCode | null) => void;
    onUnstage: () => void;
    onClose: () => void;
    /** Anchor rect of the clicked cell, in viewport coordinates. */
    anchor: DOMRect;
}

const PANEL_WIDTH = 260;

/**
 * The dropdown that opens on a grid cell.
 *
 * It is a fixed-position panel next to the cell rather than markup inside the
 * table, so the grid's horizontal scroll container can never clip it.
 */
export default function CellEditor({
    employeeName,
    date,
    currentCode,
    pending,
    staged,
    canApplyDirectly,
    canEdit,
    busy,
    asking,
    onConfirm,
    onBack,
    onApply,
    onStage,
    onUnstage,
    onClose,
    anchor,
}: Props) {
    const panelRef = useRef<HTMLDivElement>(null);
    const { activeCodes } = useShiftCodes();

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") onClose();
        };
        const onClickAway = (e: MouseEvent) => {
            if (!panelRef.current?.contains(e.target as Node)) onClose();
        };
        document.addEventListener("keydown", onKey);
        // Deferred so the click that opened the panel does not close it again.
        const id = window.setTimeout(
            () => document.addEventListener("mousedown", onClickAway),
            0,
        );
        return () => {
            document.removeEventListener("keydown", onKey);
            document.removeEventListener("mousedown", onClickAway);
            window.clearTimeout(id);
        };
    }, [onClose]);

    // Keep the panel on screen when the cell sits near the right or bottom edge.
    const left = Math.min(anchor.left, window.innerWidth - PANEL_WIDTH - 12);
    const openUpwards = anchor.bottom + 320 > window.innerHeight;
    const top = openUpwards ? undefined : anchor.bottom + 6;
    const bottom = openUpwards ? window.innerHeight - anchor.top + 6 : undefined;

    const choose = (code: ShiftCode | null) => {
        if (canApplyDirectly) {
            if (code === currentCode) {
                onClose();
                return;
            }
            onApply(code);
            return;
        }
        // Staging only. The edit joins the rest of this sitting's changes and
        // they are submitted together as a single proposal.
        if (code === currentCode) onUnstage();
        else onStage(code);
        onClose();
    };

    const readableDate = new Date(`${date}T00:00:00`).toLocaleDateString(undefined, {
        weekday: "short",
        day: "numeric",
        month: "short",
        year: "numeric",
    });

    // The swatch to highlight: what the cell will read as once this edit lands.
    const highlighted = staged === undefined ? currentCode : staged;

    return (
        <div
            ref={panelRef}
            style={{ left, top, bottom, width: PANEL_WIDTH }}
            className="fixed z-50 rounded-xl border border-white/10 bg-surface p-3 shadow-2xl shadow-black/50 backdrop-blur-xl"
        >
            <div className="mb-2 border-b border-white/10 pb-2">
                <p className="truncate text-sm font-semibold text-paper">{employeeName}</p>
                <p className="text-[11px] text-muted">{readableDate}</p>
            </div>

            {pending && (
                <div className="mb-2 rounded-lg border border-gold/30 bg-gold/10 p-2">
                    <p className="flex items-center gap-1.5 text-[11px] text-gold">
                        Awaiting approval:
                        <ShiftChip code={pending.current_code} />
                        <span aria-hidden>&rarr;</span>
                        <ShiftChip code={pending.requested_code} />
                    </p>
                    <p className="mt-1 text-[10px] leading-tight text-gold/70">
                        Withdraw the proposal from the requests panel to change this day
                        again.
                    </p>
                </div>
            )}

            {staged !== undefined && !pending && (
                <div className="mb-2 flex items-center gap-1.5 rounded-lg border border-teal-300/35 bg-teal-300/[0.07] p-2 text-[11px] text-teal-100">
                    Staged:
                    <ShiftChip code={currentCode} />
                    <span aria-hidden>&rarr;</span>
                    <ShiftChip code={staged} />
                    <button
                        onClick={() => {
                            onUnstage();
                            onClose();
                        }}
                        className="ml-auto font-medium underline-offset-2 hover:underline"
                    >
                        Undo
                    </button>
                </div>
            )}

            {asking ? (
                <>
                    <p className="mb-2 flex items-center gap-1.5 text-[11px] text-paper-soft">
                        <ShiftChip code={currentCode} />
                        <span aria-hidden>&rarr;</span>
                        <ShiftChip code={asking.code} />
                    </p>
                    <LeaveEditWarning
                        effects={asking.effects}
                        confirmLabel="Change it"
                        busy={busy}
                        onBack={onBack}
                        onConfirm={onConfirm}
                    />
                </>
            ) : !canEdit ? (
                <p className="text-[11px] text-muted">
                    You can only change your own row.
                </p>
            ) : (
                <>
                    <div className="grid max-h-56 grid-cols-4 gap-1.5 overflow-y-auto pr-0.5">
                        {activeCodes.map(({ code, label, bg, fg }) => {
                            const active = code === highlighted;
                            return (
                                <button
                                    key={code}
                                    onClick={() => choose(code)}
                                    disabled={busy || !!pending}
                                    title={label}
                                    className={`flex h-8 items-center justify-center rounded-lg text-[11px] font-bold ring-1 transition disabled:cursor-not-allowed disabled:opacity-40 ${active
                                        ? "ring-2 ring-white"
                                        : "ring-black/25 hover:ring-white/60"
                                        }`}
                                    style={{ background: bg, color: fg }}
                                >
                                    {code}
                                </button>
                            );
                        })}
                        <button
                            onClick={() => choose(null)}
                            disabled={busy || !!pending}
                            title="Clear this day"
                            className={`col-span-4 mt-0.5 flex h-8 items-center justify-center rounded-lg border border-dashed text-[11px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${highlighted === null
                                ? "border-white/60 text-paper"
                                : "border-white/20 text-paper-soft hover:border-white/40 hover:text-paper"
                                }`}
                        >
                            Clear day
                        </button>
                    </div>

                    <p className="mt-2 text-[10px] leading-tight text-muted">
                        {pending
                            ? "This day is already awaiting approval."
                            : canApplyDirectly
                                ? "Applied immediately."
                                : "Collected with your other edits, then submitted as one proposal."}
                    </p>
                </>
            )}
        </div>
    );
}
