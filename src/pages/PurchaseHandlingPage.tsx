import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { PackageCheck, Printer, User, X } from "lucide-react";

import Alert from "@/components/ui/Alert";
import History from "@/components/purchasing/History";
import Lines from "@/components/purchasing/Lines";
import { BackLink, PageState } from "@/components/purchasing/PageParts";
import PurchaseFile from "@/components/purchasing/PurchaseFile";
import Summary, { Flag } from "@/components/purchasing/Summary";
import { RequestedItems } from "@/components/purchasing/Tracking";
import { EVENT_LABEL, PETTY_CASH_REASON, STATUS_CHIP, TIER_LABEL, rp, when } from "@/components/purchasing/labels";
import { listPath, purchasePath } from "@/components/purchasing/paths";
import { printOrder } from "@/components/purchasing/printOrder";
import ApproveStep, { ConfirmUrgentStep, DecideAmountStep } from "@/components/purchasing/steps/Approve";
import MatchStep from "@/components/purchasing/steps/Match";
import OrderStep from "@/components/purchasing/steps/Order";
import RegisterStep from "@/components/purchasing/steps/Register";
import SourceStep from "@/components/purchasing/steps/Source";
import { usePurchase } from "@/components/purchasing/usePurchase";
import { useAuth } from "@/contexts/AuthContext";
import {
    purchaseService,
    type PurchaseAction,
    type PurchaseSettings,
    type PurchaseStatus,
} from "@/services/purchaseService";

/*
 * The handling page, at /purchasing/register/<id>: finance's, the director's
 * and the approver's.
 *
 * One purchase in full. Beside each other on a wide screen: what was asked
 * for, the summary, the purchase file and the history; and the step the
 * caller may take now, which is where the wide things are (the line editor,
 * the match). In one column the order is what was asked for, the step, then
 * the rest: nobody registers or approves a request before reading it. The
 * server lists the caller's steps in `can`; a panel appears
 * only for its step, so the director, and the approver outside their own
 * steps, read the same page with no step on it.
 *
 * Each step asks for its own documents by name. Requesting and checking in
 * are other pages: someone who also raised this purchase, or is its checker,
 * gets a link to theirs.
 */

/** Whose move it is, for someone reading a purchase they can't act on now. */
const STANDS: Record<PurchaseStatus, string> = {
    draft: "Still a draft: the requester has not submitted it.",
    submitted: "With finance, to register.",
    sourcing: "With finance: the lines, the quotes, the vendor and the amount.",
    awaiting_approval: "With the approver.",
    approved: "With finance, to issue the order.",
    ordered: "Ordered. The checker records the delivery when it arrives.",
    received: "With finance, to match the invoice.",
    amount_review: "With the approver: the invoice is above the approved amount.",
    matched: "Matched. The payment is with finance requests.",
    paid: "Paid.",
    cancelled: "Cancelled.",
};

/*
 * The steps that move a purchase on. Changing the checker is not one: after
 * the order the move is the checker's, and finance reads that first.
 */
const STEPS: PurchaseAction[] = [
    "register", "source", "approve", "confirm_urgent", "decide_amount", "issue_order", "match", "ask_amount",
];

export default function PurchaseHandlingPage() {
    const { id } = useParams();
    const { user } = useAuth();
    const { purchase: p, state, error, busy, run, upload, removeDocument, prompted } = usePurchase(id, "full");
    const [settings, setSettings] = useState<PurchaseSettings | null>(null);

    useEffect(() => {
        purchaseService.settings().then((res) => setSettings(res.data)).catch(() => undefined);
    }, []);

    const back = listPath("full");
    if (state !== "ready" || !p) {
        return <PageState state={state === "ready" ? "missing" : state} error={error} back={back} backLabel="Register" />;
    }

    const can = (a: PurchaseAction) => p.can.includes(a);
    const chip = STATUS_CHIP[p.status];
    // A closed purchase says how it was closed: finance declined the request,
    // the approver rejected it, or it was cancelled.
    const closed =
        p.status !== "cancelled" ? null
        : p.events.some((e) => e.kind === "declined") ? "Declined"
        : p.events.some((e) => e.kind === "rejected") ? "Rejected"
        : "Cancelled";

    // The note that sent it back to where it is now.
    const lastNote = [...p.events].reverse().find((e) => ["returned", "sent_back", "delivery_rejected"].includes(e.kind));
    const showNote =
        lastNote &&
        ((lastNote.kind === "returned" && p.status === "draft") ||
            (lastNote.kind === "sent_back" && p.status === "sourcing") ||
            (lastNote.kind === "delivery_rejected" && p.status === "ordered"));

    // Small enough for petty cash? Pointed out, never refused: an urgent or
    // related-party purchase belongs here at any value, and the tier counts
    // the vendor's whole month.
    const amount = p.approval_amount ?? ((p.estimated_total ?? 0) > 0 ? p.estimated_total! : null);
    const small =
        settings !== null &&
        amount !== null &&
        amount > 0 &&
        amount <= settings.petty_cash_limit &&
        (p.status === "submitted" || p.status === "sourcing") &&
        (can("decline") || can("cancel"));

    const cancel = (suggestions?: string[]) =>
        void prompted(
            "Cancel this purchase?",
            "Say why it is cancelled. Cancelling is final, and the requester is told.",
            (reason) => purchaseService.cancel(p.id, reason),
            { danger: true, confirmLabel: "Cancel purchase", cancelLabel: "Keep it", suggestions },
        );
    const decline = () =>
        void prompted(
            "Decline this request?",
            "For a request that doesn't belong in purchasing. Say why: the requester is told, and declining is final.",
            (reason) => purchaseService.decline(p.id, reason),
            { danger: true, confirmLabel: "Decline", suggestions: [PETTY_CASH_REASON] },
        );

    const btn = "px-3 py-1.5 text-xs";

    return (
        <div className="dtg-fade-in space-y-5">
            <BackLink to={back}>Register</BackLink>

            <header className="flex flex-wrap items-end justify-between gap-3">
                <div className="min-w-0 space-y-2">
                    <div>
                        <p className="dtg-eyebrow">{p.order_number ? `Order ${p.order_number}` : "Purchasing"}</p>
                        <h1 className="mt-1.5 break-words text-2xl font-bold tracking-tight text-paper">
                            <span className="font-mono text-paper-soft">{p.reference ?? "Request"} · </span>
                            {p.title}
                        </h1>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <span className={`rounded-full border px-2 py-0.5 text-micro font-semibold uppercase tracking-label ${chip.cls}`}>
                            {chip.label}
                        </span>
                        {p.urgent && <Flag tone="gold">Urgent</Flag>}
                        {p.late_entry && <Flag tone="danger">Late entry</Flag>}
                        {p.self_approved && <Flag tone="gold">Self-approved</Flag>}
                        {p.related_party && <Flag tone="gold">Related party</Flag>}
                        {p.sole_source && <Flag tone="gold">Sole source</Flag>}
                        {p.tier && <span className="text-micro text-muted">{TIER_LABEL[p.tier]}</span>}
                    </div>
                </div>
                {/* The caller's other pages for this purchase. */}
                <div className="flex flex-wrap gap-2">
                    {p.views.includes("requester") && (
                        <Link to={purchasePath("requester", p.id)} className={`dtg-btn-secondary ${btn}`}>
                            <User className="h-3.5 w-3.5" />
                            Your request
                        </Link>
                    )}
                    {p.views.includes("checker") && (
                        <Link to={purchasePath("checker", p.id)} className={`${p.status === "ordered" ? "dtg-btn-primary" : "dtg-btn-secondary"} ${btn}`}>
                            <PackageCheck className="h-3.5 w-3.5" />
                            {p.status === "ordered" ? "Record the delivery" : "The delivery you checked"}
                        </Link>
                    )}
                </div>
            </header>

            {error && <Alert tone="danger">{error}</Alert>}
            {showNote && lastNote && (
                <Alert tone="warning">
                    <span className="font-semibold">
                        {EVENT_LABEL[lastNote.kind]} by {lastNote.actor_name}:
                    </span>{" "}
                    {lastNote.note}
                </Alert>
            )}
            {closed && p.cancel_reason && <Alert tone="danger">{closed}: {p.cancel_reason}</Alert>}
            {p.urgent && p.urgent_detail && !p.urgent_detail.confirmed_at && p.status !== "draft" && p.status !== "submitted" && p.status !== "cancelled" && (
                <Alert tone="warning">
                    Urgent approval given by {p.urgent_detail.channel === "phone" ? "phone" : "WhatsApp"}
                    {p.urgent_detail.approved_at && ` on ${when(p.urgent_detail.approved_at)}`}. The approver has not
                    confirmed it here yet; it can't be paid until they do.
                </Alert>
            )}
            {small && settings && (
                <Alert tone="info">
                    At {rp(amount)} this is at or below the petty-cash limit of {rp(settings.petty_cash_limit)}. If
                    nothing else brings it here (an urgent or related-party purchase, a sole source, or more from the
                    same vendor this month), it can be bought from petty cash instead.{" "}
                    <button type="button" disabled={busy} onClick={() => (can("decline") ? decline() : cancel([PETTY_CASH_REASON]))} className="dtg-link">
                        {can("decline") ? "Decline it" : "Cancel it"}
                    </button>
                </Alert>
            )}

            <div className="grid gap-5 xl:grid-cols-[20rem_minmax(0,1fr)] xl:items-start">
                {/* What was asked, the facts, the file, the history: a column
                    of its own on a wide screen. Below that its panels join the
                    one column, the request above the step and the rest under it. */}
                <div className="contents xl:block xl:space-y-5">
                    <section className="dtg-panel order-1 space-y-3 px-5 py-5">
                        <RequestedItems p={p} />
                        {p.urgent && p.urgent_detail?.note && (
                            <p className="text-xs text-paper-soft">
                                <span className="font-semibold text-gold">Urgent:</span> {p.urgent_detail.note}
                            </p>
                        )}
                    </section>
                    <section className="dtg-panel order-3 space-y-3 px-5 py-5">
                        <p className="dtg-eyebrow">Summary</p>
                        <Summary p={p} />
                    </section>
                    <section className="dtg-panel order-3 px-5 py-5">
                        <PurchaseFile p={p} busy={busy} onUpload={(k, f) => void upload(k, f)} onRemove={(d) => void removeDocument(d)} />
                    </section>
                    <section className="dtg-panel order-3 px-5 py-5">
                        <History events={p.events} />
                    </section>
                </div>

                {/* The step the caller may take now. */}
                <div className="order-2 min-w-0 space-y-5">
                    {!STEPS.some(can) && (
                        <section className="dtg-panel space-y-2 px-5 py-5">
                            <p className="dtg-eyebrow">Where it stands</p>
                            <p className="text-sm text-paper-soft">
                                {p.status === "ordered" && p.checker?.name
                                    ? `Ordered. ${p.checker.name} records the delivery when it arrives.`
                                    : closed ? `${closed}.` : STANDS[p.status]}
                            </p>
                        </section>
                    )}

                    {can("register") && <RegisterStep p={p} busy={busy} run={run} prompted={prompted} upload={upload} onDecline={decline} />}
                    {can("source") && <SourceStep p={p} busy={busy} run={run} upload={upload} />}
                    {can("approve") && <ApproveStep p={p} me={user?.id} busy={busy} prompted={prompted} />}
                    {can("confirm_urgent") && <ConfirmUrgentStep p={p} busy={busy} run={run} />}
                    {can("decide_amount") && <DecideAmountStep p={p} busy={busy} run={run} prompted={prompted} />}
                    {(can("issue_order") || can("change_checker")) && <OrderStep p={p} busy={busy} run={run} />}
                    {(can("match") || can("ask_amount")) && <MatchStep p={p} busy={busy} run={run} upload={upload} />}

                    {(can("cancel") || p.order_number) && (
                        <div className="flex flex-wrap gap-2">
                            {p.order_number && (
                                <button type="button" onClick={() => printOrder(p)} className={`dtg-btn-secondary ${btn}`}>
                                    <Printer className="h-3.5 w-3.5" />
                                    Print order
                                </button>
                            )}
                            {can("cancel") && (
                                <button type="button" disabled={busy} onClick={() => cancel()} className={`dtg-btn-ghost ${btn} text-danger`}>
                                    <X className="h-3.5 w-3.5" />
                                    Cancel purchase
                                </button>
                            )}
                        </div>
                    )}

                    {/* While sourcing, finance has the lines open in the step above;
                        before that there are none to show. */}
                    {!can("source") && (p.lines ?? []).length > 0 && (
                        <section className="dtg-panel px-5 py-5">
                            <Lines p={p} priced />
                        </section>
                    )}
                </div>
            </div>
        </div>
    );
}
