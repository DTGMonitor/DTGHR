import type { LeaveEditEffect } from "@/types/schedule";

interface Props {
    effects: LeaveEditEffect[];
    confirmLabel: string;
    busy: boolean;
    onBack: () => void;
    onConfirm: () => void;
}

const day = (iso: string) =>
    new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

const span = (start: string, end: string) =>
    start === end ? day(start) : `${day(start)} to ${day(end)}`;

const code = (c: string | null) => c ?? "blank";

/**
 * What a roster edit does to approved leave and to the annual balance, asked
 * before it is saved. It informs and never refuses: HR moves leave on the
 * roster for good reasons, but has to know that it is leave.
 */
export default function LeaveEditWarning({ effects, confirmLabel, busy, onBack, onConfirm }: Props) {
    return (
        <div className="rounded-lg border border-gold/30 bg-gold/10 p-3 text-[11px] leading-snug text-paper-soft">
            <div className="max-h-60 space-y-3 overflow-y-auto">
                {effects.map((e) => {
                    const hasBalance = e.balance_before !== null && e.balance_after !== null;
                    return (
                        <div key={e.employee_id} className="space-y-1.5">
                            {e.leaves.map((l) => (
                                <div key={l.id}>
                                    <p className="font-semibold text-gold">
                                        {e.employee_name} has approved {l.leave_type.replace(/_/g, " ")} leave,{" "}
                                        {span(l.start_date, l.end_date)}
                                    </p>
                                    {l.days.map((d) => (
                                        <p key={d.date}>
                                            {day(d.date)}: {code(d.from_code)} → {code(d.to_code)}
                                            {d.still_charged && " (still charged to annual leave)"}
                                        </p>
                                    ))}
                                </div>
                            ))}
                            {e.leaves.length === 0 && (
                                <p className="font-semibold text-gold">
                                    This changes {e.employee_name}&rsquo;s annual leave
                                </p>
                            )}
                            {e.unrequested_days.length > 0 && (
                                <p>No leave request covers {e.unrequested_days.map(day).join(", ")}.</p>
                            )}
                            {hasBalance && (
                                <p>
                                    Annual balance:{" "}
                                    <span className="font-mono font-semibold text-paper">
                                        {e.balance_before === e.balance_after
                                            ? `${e.balance_before!.toFixed(2)}, unchanged`
                                            : `${e.balance_before!.toFixed(2)} → ${e.balance_after!.toFixed(2)}`}
                                    </span>
                                </p>
                            )}
                        </div>
                    );
                })}
            </div>
            <div className="mt-3 flex gap-2">
                <button
                    type="button"
                    onClick={onBack}
                    disabled={busy}
                    className="flex-1 rounded-lg border border-white/10 px-3 py-1.5 font-medium text-paper-soft transition hover:bg-white/5 disabled:opacity-50"
                >
                    Go back
                </button>
                <button
                    type="button"
                    onClick={onConfirm}
                    disabled={busy}
                    className="flex-1 rounded-lg bg-gold/20 px-3 py-1.5 font-semibold text-gold transition hover:bg-gold/30 disabled:opacity-50"
                >
                    {busy ? "Saving..." : confirmLabel}
                </button>
            </div>
        </div>
    );
}
