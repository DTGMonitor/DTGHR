import { Link, useParams } from "react-router-dom";
import { ClipboardList } from "lucide-react";

import Alert from "@/components/ui/Alert";
import History from "@/components/purchasing/History";
import Lines from "@/components/purchasing/Lines";
import { BackLink, PageState } from "@/components/purchasing/PageParts";
import { FileList } from "@/components/purchasing/PurchaseFile";
import Summary from "@/components/purchasing/Summary";
import { day } from "@/components/purchasing/labels";
import { listPath, purchasePath } from "@/components/purchasing/paths";
import ReceiveStep from "@/components/purchasing/steps/Receive";
import { usePurchase } from "@/components/purchasing/usePurchase";

/*
 * The checker's page, at /purchasing/check/<id>.
 *
 * Whoever finance named counts and inspects the delivery here, usually on a
 * phone and standing next to it: one column, the goods received form first.
 * The page asks the server for the checker's copy, which has the order, the
 * vendor's name and the lines, and no prices -- whoever the checker is, the
 * approver included.
 */

export default function PurchaseCheckPage() {
    const { id } = useParams();
    const { purchase: p, state, error, busy, run, upload } = usePurchase(id, "checker");

    const back = listPath("checker");
    if (state !== "ready" || !p) {
        return <PageState state={state === "ready" ? "missing" : state} error={error} back={back} backLabel="To check" />;
    }

    const receiving = p.can.includes("receive");
    const rejected = [...p.events].reverse().find((e) => e.kind === "ordered" || e.kind === "delivery_rejected");

    return (
        <div className="dtg-fade-in mx-auto max-w-2xl space-y-5">
            <BackLink to={back}>To check</BackLink>

            <header className="flex flex-wrap items-end justify-between gap-3">
                <div className="min-w-0">
                    <p className="dtg-eyebrow">Goods received</p>
                    <h1 className="mt-1.5 break-words text-2xl font-bold tracking-tight text-paper">
                        {p.order_number && <span className="font-mono text-paper-soft">{p.order_number} · </span>}
                        {p.title}
                    </h1>
                    {p.vendor?.name && <p className="mt-1 text-sm text-paper-soft">From {p.vendor.name}</p>}
                </div>
                {p.views.includes("full") && (
                    <Link to={purchasePath("full", p.id)} className="dtg-btn-secondary px-3 py-1.5 text-xs">
                        <ClipboardList className="h-3.5 w-3.5" />
                        Open in the register
                    </Link>
                )}
            </header>

            {error && <Alert tone="danger">{error}</Alert>}
            {receiving && rejected?.kind === "delivery_rejected" && (
                <Alert tone="warning">
                    <p className="font-semibold">The last delivery was rejected{rejected.note ? ":" : "."}</p>
                    {rejected.note && <p className="mt-1 whitespace-pre-wrap">{rejected.note}</p>}
                    <p className="mt-1">Record the next one when it arrives.</p>
                </Alert>
            )}

            {receiving ? (
                // A form per delivery: after a rejected one it starts empty again.
                <ReceiveStep key={rejected?.id ?? "first"} p={p} busy={busy} run={run} upload={upload} />
            ) : (
                <Alert tone={p.grn_at ? "success" : "info"}>
                    {p.grn_at ? (
                        <>
                            <p>Goods received on {day(p.grn_at)}. Nothing more to do here.</p>
                            {p.grn_note && <p className="mt-1 whitespace-pre-wrap">Note: {p.grn_note}</p>}
                        </>
                    ) : (
                        "Nothing to record here now."
                    )}
                </Alert>
            )}

            <section className="dtg-panel space-y-3 px-5 py-5">
                <p className="dtg-eyebrow">The order</p>
                <Summary p={p} />
            </section>

            {!receiving && (
                <section className="dtg-panel px-5 py-5">
                    <Lines p={p} priced={false} />
                </section>
            )}

            <section className="dtg-panel space-y-3 px-5 py-5">
                <p className="dtg-eyebrow">Photos and delivery notes</p>
                <FileList purchaseId={p.id} documents={p.documents} empty="None yet." />
            </section>

            {p.events.length > 0 && (
                <section className="dtg-panel px-5 py-5">
                    <History events={p.events} />
                </section>
            )}
        </div>
    );
}
