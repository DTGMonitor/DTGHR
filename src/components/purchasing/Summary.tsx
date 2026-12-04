import { Link } from "react-router-dom";

import type { Purchase } from "@/services/purchaseService";
import { day, rp } from "./labels";

/** The facts of one purchase. A checker's copy has no amounts in it. */
export default function Summary({ p }: { p: Purchase }) {
    const rows: [string, React.ReactNode][] = [
        ["Requested by", p.requester.name ?? "—"],
        ["Needed by", day(p.needed_by)],
    ];
    if (p.shape !== "checker") {
        rows.push(["Cost code", p.cost_code || "—"]);
        rows.push(["Estimated", rp(p.estimated_total)]);
        if (p.approval_amount != null) rows.push(["To approve", rp(p.approval_amount)]);
        if (p.approved_amount != null)
            rows.push(["Approved", `${rp(p.approved_amount)}${p.approved_by_name ? ` by ${p.approved_by_name}` : ""}`]);
    }
    rows.push(["Vendor", p.vendor?.name ?? "—"]);
    if (p.order_number) rows.push(["Order", `${p.order_number} · ${day(p.ordered_at)}`]);
    if (p.checker) rows.push(["Checker", p.checker.name ?? "—"]);
    if (p.grn_at) rows.push(["Received", day(p.grn_at)]);
    if (p.invoice) rows.push(["Invoice", `${p.invoice.number} · ${rp(p.invoice.total)} (net ${rp(p.invoice.net_payable)})`]);
    if (p.finance_request)
        rows.push([
            "Payment",
            <Link key="fr" to={`/finance-requests?open=${p.finance_request.id}`} className="dtg-link font-mono text-xs">
                {p.finance_request.reference} ({p.finance_request.status.replace("_", " ")})
            </Link>,
        ]);
    if (p.paid_on) rows.push(["Paid", day(p.paid_on)]);

    return (
        <div className="space-y-3">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                {rows.map(([k, v]) => (
                    <div key={k}>
                        <dt className="text-micro uppercase tracking-label text-muted">{k}</dt>
                        <dd className="mt-0.5 break-words text-paper">{v}</dd>
                    </div>
                ))}
            </dl>
            {p.purpose && <p className="whitespace-pre-wrap text-sm leading-relaxed text-paper-soft">{p.purpose}</p>}
            {p.related_party && p.related_party_note && (
                <p className="text-xs text-paper-soft">
                    <span className="font-semibold text-gold">Related party:</span> {p.related_party_note}
                </p>
            )}
            {p.sole_source && p.sole_source_note && (
                <p className="text-xs text-paper-soft">
                    <span className="font-semibold text-gold">Sole source:</span> {p.sole_source_note}
                </p>
            )}
            {p.budget_exception_note && (
                <p className="text-xs text-paper-soft">
                    <span className="font-semibold text-gold">Budget exception:</span> {p.budget_exception_note}
                </p>
            )}
        </div>
    );
}

export function Flag({ tone, children }: { tone: "gold" | "danger"; children: React.ReactNode }) {
    const cls = tone === "gold" ? "border-gold/30 bg-gold/10 text-gold" : "border-danger/40 bg-danger/10 text-danger";
    return <span className={`rounded-full border px-2 py-0.5 text-micro font-semibold uppercase tracking-label ${cls}`}>{children}</span>;
}
