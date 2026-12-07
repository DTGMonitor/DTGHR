import type { DocumentKind, PurchaseEvent } from "@/services/purchaseService";
import { DOC_KIND, EVENT_LABEL, day, rp, when } from "./labels";

function describe(e: PurchaseEvent): string {
    // The checker's copy carries the delivery steps without their detail:
    // say what happened, and leave out the parts it would have filled.
    if (!e.detail || Array.isArray(e.detail)) {
        if (e.kind === "document_added") return "Attached a file";
        if (e.kind === "document_removed") return "Removed a file";
        return EVENT_LABEL[e.kind] ?? e.kind;
    }
    const d = e.detail as Record<string, unknown>;
    const s = (k: string) => (d[k] === undefined || d[k] === null ? "" : String(d[k]));
    switch (e.kind) {
        case "document_added":
        case "document_removed":
            return `${EVENT_LABEL[e.kind]} ${DOC_KIND[s("kind") as DocumentKind]?.toLowerCase() ?? "a document"}: ${s("filename")}`;
        case "registered":
            return `Registered as ${s("reference")}`;
        case "vendor_chosen":
            return `Vendor chosen: ${s("vendor")}`;
        case "sent_for_approval":
            return `Sent for approval: ${rp(Number(d.amount))}, ${s("tier")} tier`;
        case "approved":
            return `Approved ${rp(Number(d.amount))}`;
        case "ordered":
            return `Order ${s("order_number")} issued; checker ${s("checker")}`;
        case "checker_changed":
            return `Checker changed from ${s("from")} to ${s("to")}`;
        case "matched":
            return `Matched; ${s("finance_request")} for ${rp(Number(d.net_payable))} sent for payment`;
        case "paid":
            return `Paid on ${day(s("paid_on"))}`;
        default:
            return EVENT_LABEL[e.kind] ?? e.kind;
    }
}

/** The full history: who did what, and when. Not the requester's (see Tracking). */
export default function History({ events }: { events: PurchaseEvent[] }) {
    return (
        <div>
            <p className="dtg-eyebrow">History</p>
            <ol className="mt-3 space-y-2.5 border-l border-white/[0.08] pl-4">
                {[...events].reverse().map((e, i) => (
                    <li key={e.id ?? i} className="relative">
                        <span className="absolute -left-[1.3rem] top-1.5 h-1.5 w-1.5 rounded-full bg-white/25" />
                        <p className="text-micro text-muted">
                            <span className="font-semibold text-paper-soft">{e.actor_name}</span> · {when(e.created_at)}
                        </p>
                        <p className="whitespace-pre-wrap text-xs leading-relaxed text-paper-soft">
                            {describe(e)}
                            {e.note && <span className="text-muted">: {e.note}</span>}
                        </p>
                    </li>
                ))}
            </ol>
        </div>
    );
}
