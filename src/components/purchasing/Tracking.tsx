import Alert from "@/components/ui/Alert";
import type { Milestone, Purchase } from "@/services/purchaseService";
import { MILESTONES, OUTCOME, day, when } from "./labels";

/*
 * How a requester follows their purchase: five milestones with dates, or the
 * outcome when it left the path, what they asked for, and a history of the
 * milestones only. No vendor, no amount, no names -- the same for every
 * requester, whatever their role.
 */

/** The requester's progress: five milestones with dates, or the outcome. */
export function Progress({ p }: { p: Purchase }) {
    const m = p.milestone;
    const reached = (k: Milestone) => Boolean(m.dates?.[k]);
    const current = m.current ? MILESTONES.findIndex((x) => x.key === m.current) : -1;
    return (
        <div className="space-y-3">
            {m.outcome && (
                <Alert tone={OUTCOME[m.outcome].tone}>
                    <span className="font-semibold">{OUTCOME[m.outcome].label}.</span> {m.note}
                    {m.outcome === "returned" && " Change your request and submit it again."}
                </Alert>
            )}
            <ol className="grid grid-cols-5 gap-1">
                {MILESTONES.map((x, i) => {
                    const done = reached(x.key);
                    const here = i === current && !m.outcome;
                    return (
                        <li key={x.key} className="space-y-1.5">
                            <div className={`h-1.5 rounded-full ${done ? (here ? "bg-signal" : "bg-signal/60") : "bg-white/10"}`} />
                            <p className={`text-micro font-semibold uppercase tracking-label ${here ? "text-signal" : done ? "text-paper-soft" : "text-muted"}`}>
                                {x.label}
                            </p>
                            <p className="text-micro text-muted">{done ? day(m.dates[x.key]) : ""}</p>
                        </li>
                    );
                })}
            </ol>
        </div>
    );
}

/** What the requester asked for, with their notes. */
export function RequestedItems({ p }: { p: Purchase }) {
    const items = p.items ?? [];
    return (
        <div>
            <p className="dtg-eyebrow">{p.shape === "requester" ? "What you asked for" : "What the requester asked for"}</p>
            <ul className="mt-2 space-y-1.5">
                {items.length === 0 && <li className="text-micro text-muted">No items.</li>}
                {items.map((i) => (
                    <li key={i.id} className="text-sm">
                        <span className="text-paper">{i.description}</span>{" "}
                        <span className="font-mono text-xs text-muted">× {i.quantity}</span>
                        {i.note && <span className="block whitespace-pre-wrap text-xs text-paper-soft">{i.note}</span>}
                    </li>
                ))}
            </ul>
        </div>
    );
}

export function MilestoneHistory({ p }: { p: Purchase }) {
    const label = (k: string) =>
        MILESTONES.find((x) => x.key === k)?.label ?? OUTCOME[k as keyof typeof OUTCOME]?.label ?? k;
    return (
        <div>
            <p className="dtg-eyebrow">History</p>
            <ol className="mt-3 space-y-2 border-l border-white/[0.08] pl-4">
                {[...p.events].reverse().map((e, i) => (
                    <li key={`${e.kind}-${i}`} className="relative">
                        <span className="absolute -left-[1.3rem] top-1.5 h-1.5 w-1.5 rounded-full bg-white/25" />
                        <p className="text-xs text-paper-soft">
                            <span className="font-semibold text-paper">{label(e.kind)}</span> · {when(e.created_at)}
                            {e.note && <span className="text-muted">: {e.note}</span>}
                        </p>
                    </li>
                ))}
            </ol>
        </div>
    );
}
