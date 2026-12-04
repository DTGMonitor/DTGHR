import { useEffect, useState } from "react";

import { purchaseService, type CheckerCandidate, type Purchase } from "@/services/purchaseService";
import type { Run } from "../usePurchase";

/** Finance issues the order and names who checks the delivery in, or changes that person. */
export default function OrderStep({ p, busy, run }: { p: Purchase; busy: boolean; run: Run }) {
    const [candidates, setCandidates] = useState<CheckerCandidate[]>([]);
    const [checker, setChecker] = useState("");
    const issuing = p.can.includes("issue_order");

    useEffect(() => {
        purchaseService.checkers(p.id).then((res) => setCandidates(res.data)).catch(() => undefined);
    }, [p.id]);

    return (
        <div className="dtg-panel space-y-3 px-5 py-5">
            <p className="text-sm font-semibold text-paper">{issuing ? "Issue the order" : "Change the checker"}</p>
            <div className="sm:max-w-md">
                <label className="dtg-label" htmlFor="order-checker">Checker: who counts and inspects the delivery</label>
                <select id="order-checker" value={checker} onChange={(e) => setChecker(e.target.value)} className="dtg-input">
                    <option value="" className="bg-surface">Choose a person…</option>
                    {candidates
                        .filter((c) => c.user_id !== p.checker?.id)
                        .map((c) => (
                            <option key={c.user_id} value={c.user_id} className="bg-surface">
                                {c.name}
                                {c.position ? ` · ${c.position}` : ""}
                            </option>
                        ))}
                </select>
                <p className="mt-1 text-micro text-muted">Never the requester, never finance. Rotate who does it.</p>
            </div>
            <button
                type="button"
                disabled={busy || !checker}
                onClick={() =>
                    void run(
                        () => (issuing ? purchaseService.issueOrder(p.id, checker) : purchaseService.changeChecker(p.id, checker)),
                        "Could not save that.",
                    ).then((ok) => ok && setChecker(""))
                }
                className="dtg-btn-primary px-3 py-1.5 text-xs"
            >
                {issuing ? "Issue order" : "Change checker"}
            </button>
        </div>
    );
}
