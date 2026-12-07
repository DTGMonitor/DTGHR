import { useState } from "react";

import { purchaseService, type Purchase } from "@/services/purchaseService";
import { AttachButton } from "../PurchaseFile";
import type { Run, Upload } from "../usePurchase";

/*
 * Goods received: the checker counts and inspects the delivery against the
 * order, takes at least one photo, and says whether it matches. Laid out for
 * a phone, since it is done standing next to the boxes.
 */
export default function ReceiveStep({ p, busy, run, upload }: { p: Purchase; busy: boolean; run: Run; upload: Upload }) {
    const [qty, setQty] = useState<Record<string, string>>(Object.fromEntries((p.lines ?? []).map((l) => [l.id, String(l.quantity)])));
    const [cond, setCond] = useState<Record<string, string>>({});
    const [matches, setMatches] = useState<"" | "yes" | "no">("");
    const [note, setNote] = useState("");
    // Only what was attached for this delivery counts: a rejected one starts again.
    const round = [...p.events].reverse().find((e) => e.kind === "ordered" || e.kind === "delivery_rejected");
    const since = (kind: string) =>
        p.documents.filter((d) => d.kind === kind && (!round || d.created_at >= round.created_at)).length;
    const photos = since("delivery_photo");
    const notes = since("delivery_note");

    return (
        <div className="dtg-panel space-y-4 px-5 py-5">
            <div>
                <p className="text-sm font-semibold text-paper">Goods received</p>
                <p className="mt-1 text-xs text-paper-soft">
                    Count and inspect the delivery against order {p.order_number}. Take at least one photo.
                </p>
            </div>
            {(p.lines ?? []).map((l) => (
                <div key={l.id} className="grid grid-cols-[1fr_5.5rem] items-end gap-2">
                    <div>
                        <p className="text-sm text-paper">
                            {l.description} <span className="text-xs text-muted">(ordered {l.quantity} {l.unit})</span>
                        </p>
                        {l.specification && <p className="whitespace-pre-wrap text-micro text-muted">{l.specification}</p>}
                        <input value={cond[l.id] ?? ""} onChange={(e) => setCond({ ...cond, [l.id]: e.target.value })}
                               placeholder="Condition (optional)" className="dtg-input mt-1 py-1.5 text-xs" />
                    </div>
                    <input type="number" inputMode="decimal" min={0} max={l.quantity} value={qty[l.id]} aria-label={`Received: ${l.description}`}
                           onChange={(e) => setQty({ ...qty, [l.id]: e.target.value })} className="dtg-input py-1.5 text-sm" />
                </div>
            ))}
            <div className="flex flex-wrap items-center gap-2">
                {p.attachable.includes("delivery_photo") && (
                    <AttachButton kind="delivery_photo" label="Add a photo" accept="image/*" camera busy={busy} onPick={(k, f) => void upload(k, f)} />
                )}
                {p.attachable.includes("delivery_note") && (
                    <AttachButton kind="delivery_note" label="Delivery note" busy={busy} onPick={(k, f) => void upload(k, f)}
                                  className="dtg-btn-ghost px-3 py-1.5 text-xs" />
                )}
                <span className="text-micro text-muted">
                    {photos} photo{photos === 1 ? "" : "s"}
                    {notes > 0 && `, ${notes} delivery note${notes === 1 ? "" : "s"}`} for this delivery
                </span>
            </div>
            <div>
                <p className="dtg-label">Does it match the order and the specification?</p>
                <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm text-paper-soft">
                    <label className="flex items-center gap-1.5">
                        <input type="radio" checked={matches === "yes"} onChange={() => setMatches("yes")} /> Yes
                    </label>
                    <label className="flex items-center gap-1.5">
                        <input type="radio" checked={matches === "no"} onChange={() => setMatches("no")} /> No: return it to the vendor
                    </label>
                </div>
            </div>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2}
                      placeholder={matches === "no" ? "What is wrong (required)" : "Note (optional)"} className="dtg-input" />
            <button
                type="button"
                disabled={busy || !matches || photos === 0}
                onClick={() =>
                    void run(
                        () =>
                            purchaseService.receive(p.id, {
                                matches: matches === "yes",
                                note: note.trim() || undefined,
                                lines: (p.lines ?? []).map((l) => ({
                                    line_id: l.id,
                                    qty_received: Number(qty[l.id]) || 0,
                                    condition: cond[l.id]?.trim() || undefined,
                                })),
                            }),
                        "Could not record it.",
                    )
                }
                className="dtg-btn-primary w-full justify-center sm:w-auto"
            >
                {matches === "no" ? "Reject delivery" : "Record goods received"}
            </button>
            {photos === 0 && <p className="text-micro text-muted">Add a photo of the delivery first.</p>}
        </div>
    );
}
