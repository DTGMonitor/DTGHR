import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ClipboardList, X } from "lucide-react";

import Alert from "@/components/ui/Alert";
import { BackLink, PageState } from "@/components/purchasing/PageParts";
import { AttachButton, FileList, requesterLabel } from "@/components/purchasing/PurchaseFile";
import RequestForm from "@/components/purchasing/RequestForm";
import { MilestoneHistory, Progress, RequestedItems } from "@/components/purchasing/Tracking";
import { day, when } from "@/components/purchasing/labels";
import { listPath, purchasePath } from "@/components/purchasing/paths";
import { usePurchase } from "@/components/purchasing/usePurchase";
import { useAuth } from "@/contexts/AuthContext";
import { purchaseService, type Purchase, type PurchaseSettings } from "@/services/purchaseService";

/*
 * The requester's page, at /purchasing/requests/new and /purchasing/requests/<id>.
 *
 * One address for the whole life of a request as its requester sees it: the
 * form while it is new or a draft (a returned request is a draft again), and
 * the tracking view once it is submitted. It asks the server for the
 * requester's copy, so it is the same page for everyone: someone from
 * finance who raised a request follows it here like anybody else, and gets a
 * link to the register, where they handle it.
 */

export default function PurchaseRequestPage() {
    const { id: param } = useParams();
    const id = param === "new" ? undefined : param;
    const navigate = useNavigate();
    const { user } = useAuth();
    const { purchase, adopt, state, error, busy, upload, removeDocument, prompted } = usePurchase(id, "requester");
    const [settings, setSettings] = useState<PurchaseSettings | null>(null);
    // A request created on this visit keeps its form as the address changes
    // from /new to its own, so a message about a file that failed stays put.
    const createdHere = useRef<string | null>(null);

    useEffect(() => {
        purchaseService.settings().then((res) => setSettings(res.data)).catch(() => undefined);
    }, []);

    const back = listPath("requester");
    if (state !== "ready") return <PageState state={state} error={error} back={back} backLabel="My requests" />;

    if (!purchase || purchase.status === "draft") {
        const saved = (p: Purchase) => {
            adopt(p);
            if (!id) {
                createdHere.current = p.id;
                navigate(purchasePath("requester", p.id), { replace: true });
            }
        };
        return (
            <div className="dtg-fade-in mx-auto max-w-3xl space-y-5">
                <BackLink to={back}>My requests</BackLink>
                <header>
                    <p className="dtg-eyebrow">Purchasing</p>
                    <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-paper">
                        {purchase ? "Purchase request (draft)" : "New purchase request"}
                    </h1>
                </header>
                <RequestForm
                    key={!id || id === createdHere.current ? "new" : id}
                    purchase={purchase}
                    userId={user?.id}
                    settings={settings}
                    onChange={saved}
                    onSubmitted={adopt}
                    onGone={() => navigate(back)}
                />
            </div>
        );
    }

    const p = purchase;
    return (
        <div className="dtg-fade-in mx-auto max-w-3xl space-y-5">
            <BackLink to={back}>My requests</BackLink>
            <header className="flex flex-wrap items-end justify-between gap-3">
                <div className="min-w-0">
                    <p className="dtg-eyebrow">Your purchase request</p>
                    <h1 className="mt-1.5 break-words text-2xl font-bold tracking-tight text-paper">
                        {p.reference && <span className="font-mono text-paper-soft">{p.reference} · </span>}
                        {p.title}
                    </h1>
                </div>
                {p.views.includes("full") && (
                    <Link to={purchasePath("full", p.id)} className="dtg-btn-secondary px-3 py-1.5 text-xs">
                        <ClipboardList className="h-3.5 w-3.5" />
                        Open in the register
                    </Link>
                )}
            </header>

            {error && <Alert tone="danger">{error}</Alert>}

            <section className="dtg-panel space-y-4 px-5 py-5 sm:px-6">
                <Progress p={p} />
                {p.can.includes("cancel") && (
                    <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                            void prompted(
                                "Cancel this request?",
                                "Say why, if you like. Cancelling is final.",
                                (reason) => purchaseService.cancel(p.id, reason || null),
                                { required: false, danger: true, confirmLabel: "Cancel request", cancelLabel: "Keep it" },
                            )
                        }
                        className="dtg-btn-ghost px-3 py-1.5 text-xs text-danger"
                    >
                        <X className="h-3.5 w-3.5" />
                        Cancel request
                    </button>
                )}
            </section>

            <section className="dtg-panel space-y-4 px-5 py-5 sm:px-6">
                {p.purpose && <p className="whitespace-pre-wrap text-sm leading-relaxed text-paper-soft">{p.purpose}</p>}
                {(p.needed_by || p.order_number) && (
                    <p className="text-sm text-paper-soft">
                        {p.needed_by && <>Needed by <span className="text-paper">{day(p.needed_by)}</span></>}
                        {p.needed_by && p.order_number && " · "}
                        {p.order_number && <>Order <span className="font-mono text-paper">{p.order_number}</span></>}
                    </p>
                )}
                {p.urgent && p.urgent_detail && (
                    <p className="text-sm text-paper-soft">
                        Urgent: approved by {p.urgent_detail.channel === "phone" ? "phone" : "WhatsApp"}
                        {p.urgent_detail.approved_at && ` on ${when(p.urgent_detail.approved_at)}`}
                        {p.urgent_detail.note && `. ${p.urgent_detail.note}`}
                    </p>
                )}
                <RequestedItems p={p} />
            </section>

            <section className="dtg-panel space-y-3 px-5 py-5 sm:px-6">
                <p className="dtg-eyebrow">Your attachments</p>
                <FileList purchaseId={p.id} documents={p.documents} onRemove={(d) => void removeDocument(d)}
                          label={requesterLabel} uploader={false} />
                {p.attachable.includes("request") && (
                    <AttachButton kind="request" label="Attach a file" busy={busy} onPick={(k, f) => void upload(k, f)} />
                )}
            </section>

            <section className="dtg-panel px-5 py-5 sm:px-6">
                <MilestoneHistory p={p} />
            </section>
        </div>
    );
}
