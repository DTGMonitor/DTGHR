import { Check, CornerUpLeft } from "lucide-react";

import Alert from "@/components/ui/Alert";
import { purchaseService, type Purchase } from "@/services/purchaseService";
import { TIER_LABEL, rp, when } from "../labels";
import type { Prompted, Run } from "../usePurchase";

/* The approver's steps: the decision, an urgent approval confirmed in writing, a higher invoice. */

export default function ApproveStep({
    p,
    me,
    busy,
    prompted,
}: {
    p: Purchase;
    /** The caller's user id. */
    me: string | undefined;
    busy: boolean;
    prompted: Prompted;
}) {
    return (
        <div className="dtg-panel space-y-3 px-5 py-5">
            <p className="text-sm font-semibold text-paper">
                Approve {p.vendor?.name} for {rp(p.approval_amount)}?
            </p>
            <p className="text-xs text-paper-soft">
                {p.tier && TIER_LABEL[p.tier]}. Vendor this month including this purchase: {rp(p.route_value)}. The
                quotes and the comparison are in the purchase file.
            </p>
            {p.requester.id === me && (
                <Alert tone="info">
                    This is your own request. Approving it is allowed, and it is marked self-approved for the monthly
                    review.
                </Alert>
            )}
            {p.related_party && <Alert tone="warning">Related party declared: {p.related_party_note}</Alert>}
            <div className="flex flex-wrap gap-2">
                <button
                    type="button"
                    disabled={busy}
                    onClick={() => void prompted(`Approve ${p.reference}?`, "Your approval is recorded in writing. Add a note if you like.",
                        (note) => purchaseService.approve(p.id, note || undefined), { required: false, confirmLabel: "Approve" })}
                    className="dtg-btn-primary px-3 py-1.5 text-xs"
                >
                    <Check className="h-3.5 w-3.5" />
                    Approve
                </button>
                <button
                    type="button"
                    disabled={busy}
                    onClick={() => void prompted("Send it back to finance?", "Say what should change: re-quote, a revised specification…",
                        (note) => purchaseService.sendBack(p.id, note))}
                    className="dtg-btn-secondary px-3 py-1.5 text-xs"
                >
                    <CornerUpLeft className="h-3.5 w-3.5" />
                    Send back
                </button>
                <button
                    type="button"
                    disabled={busy}
                    onClick={() => void prompted("Reject this purchase?", "Say why. Rejecting cancels it.",
                        (reason) => purchaseService.reject(p.id, reason), { danger: true, confirmLabel: "Reject" })}
                    className="dtg-btn-ghost px-3 py-1.5 text-xs text-danger"
                >
                    Reject
                </button>
            </div>
        </div>
    );
}

export function ConfirmUrgentStep({ p, busy, run }: { p: Purchase; busy: boolean; run: Run }) {
    return (
        <div className="dtg-panel space-y-3 px-5 py-5">
            <p className="text-sm text-paper-soft">
                You approved this urgent purchase by {p.urgent_detail?.channel === "phone" ? "phone" : "WhatsApp"}
                {p.urgent_detail?.approved_at && ` on ${when(p.urgent_detail.approved_at)}`}: {p.vendor?.name},{" "}
                {rp(p.approved_amount)}. Confirm it here so it can be paid.
            </p>
            <button type="button" disabled={busy} onClick={() => void run(() => purchaseService.confirmUrgent(p.id), "Could not confirm it.")}
                    className="dtg-btn-primary px-3 py-1.5 text-xs">
                <Check className="h-3.5 w-3.5" />
                Confirm my approval
            </button>
        </div>
    );
}

export function DecideAmountStep({ p, busy, run, prompted }: { p: Purchase; busy: boolean; run: Run; prompted: Prompted }) {
    return (
        <div className="dtg-panel space-y-3 px-5 py-5">
            <p className="text-sm text-paper-soft">
                The invoice is {rp(p.amount_review_amount)} against the approved {rp(p.approved_amount)}.
            </p>
            <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy} onClick={() => void run(() => purchaseService.decideAmount(p.id, true), "Could not approve it.")}
                        className="dtg-btn-primary px-3 py-1.5 text-xs">
                    Approve {rp(p.amount_review_amount)}
                </button>
                <button
                    type="button"
                    disabled={busy}
                    onClick={() => void prompted("Decline the higher amount?", "Finance asks the vendor for a corrected invoice.",
                        (note) => purchaseService.decideAmount(p.id, false, note || undefined), { required: false, danger: true, confirmLabel: "Decline" })}
                    className="dtg-btn-secondary px-3 py-1.5 text-xs"
                >
                    Decline
                </button>
            </div>
        </div>
    );
}
