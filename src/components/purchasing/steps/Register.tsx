import { useEffect, useState } from "react";
import { CornerUpLeft, X } from "lucide-react";

import Alert from "@/components/ui/Alert";
import MoneyInput from "@/components/ui/MoneyInput";
import { purchaseService, type Purchase } from "@/services/purchaseService";
import { vendorService, type Vendor } from "@/services/vendorService";
import { when } from "../labels";
import LineEditor, { toInput, type LineRow } from "../LineEditor";
import { AttachButton } from "../PurchaseFile";
import type { Prompted, Run, Upload } from "../usePurchase";

/*
 * Finance's first step on a submitted request: register it, return it to the
 * requester with a note, or decline it with a reason when it doesn't belong
 * in this flow (small enough for petty cash, for one).
 */
export default function RegisterStep({
    p,
    busy,
    run,
    prompted,
    upload,
    onDecline,
}: {
    p: Purchase;
    busy: boolean;
    run: Run;
    prompted: Prompted;
    upload: Upload;
    /** Ask for the reason and decline: the page owns it, since its petty-cash note offers it too. */
    onDecline: () => void;
}) {
    const [budget, setBudget] = useState(true);
    const [exception, setException] = useState("");
    const [costCode, setCostCode] = useState(p.cost_code ?? "");
    const [vendors, setVendors] = useState<Vendor[]>([]);
    const [vendorId, setVendorId] = useState("");
    const [amount, setAmount] = useState("");
    // An urgent request is approved as it is registered, so finance writes
    // the lines now. Otherwise they are seeded from the items and detailed
    // while sourcing.
    const [rows, setRows] = useState<LineRow[]>(() =>
        (p.items ?? []).map((i) => ({
            line_type: "expense",
            description: i.description,
            specification: i.note ?? "",
            quantity: String(i.quantity),
            unit: "pcs",
            unit_price: "",
            asset_category_id: "",
            client_po_id: "",
        })),
    );

    useEffect(() => {
        if (p.urgent) vendorService.list().then((res) => setVendors(res.data.items)).catch(() => undefined);
    }, [p.urgent]);

    const exceptions = p.documents.filter((d) => d.kind === "budget_exception").length;

    return (
        <div className="dtg-panel space-y-3 px-5 py-5">
            <p className="text-sm font-semibold text-paper">Register the request</p>
            <label className="flex items-center gap-2 text-sm text-paper-soft">
                <input type="checkbox" checked={budget} onChange={(e) => setBudget(e.target.checked)} className="h-3.5 w-3.5" />
                Budget is available
            </label>
            {!budget && (
                <div className="space-y-2">
                    <div>
                        <label className="dtg-label" htmlFor="register-exception">The approver's written exception</label>
                        <textarea id="register-exception" value={exception} onChange={(e) => setException(e.target.value)} rows={2} className="dtg-input" />
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        {p.attachable.includes("budget_exception") && (
                            <AttachButton kind="budget_exception" label="Attach the written exception" busy={busy} onPick={(k, f) => void upload(k, f)} />
                        )}
                        <span className="text-micro text-muted">
                            {exceptions > 0 ? `${exceptions} attached.` : "Not attached yet. It is needed before registering without budget."}
                        </span>
                    </div>
                </div>
            )}
            <div className="sm:max-w-xs">
                <label className="dtg-label" htmlFor="register-cost-code">Cost code</label>
                <input id="register-cost-code" value={costCode} onChange={(e) => setCostCode(e.target.value)} maxLength={60} className="dtg-input" />
            </div>
            {p.urgent && (
                <>
                    <Alert tone="info">
                        Urgent: approved by {p.urgent_detail?.channel === "phone" ? "phone" : "WhatsApp"}
                        {p.urgent_detail?.approved_at && ` on ${when(p.urgent_detail.approved_at)}`}
                        {p.urgent_detail?.note && `: ${p.urgent_detail.note}`}. Registering it approves it.
                    </Alert>
                    <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                            <label className="dtg-label" htmlFor="register-vendor">Vendor the approver named</label>
                            <select id="register-vendor" value={vendorId} onChange={(e) => setVendorId(e.target.value)} className="dtg-input">
                                <option value="" className="bg-surface">Choose the vendor…</option>
                                {vendors.map((v) => (
                                    <option key={v.id} value={v.id} className="bg-surface">{v.name}</option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="dtg-label" htmlFor="register-amount">Amount the approver approved</label>
                            <MoneyInput id="register-amount" value={amount} onChange={setAmount} className="dtg-input" />
                        </div>
                    </div>
                    <div>
                        <p className="dtg-label">What is bought</p>
                        <LineEditor rows={rows} onChange={setRows} />
                    </div>
                </>
            )}
            <div className="flex flex-wrap gap-2">
                <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                        void run(
                            () =>
                                purchaseService.register(p.id, {
                                    budget_confirmed: budget,
                                    budget_exception_note: budget ? null : exception.trim() || null,
                                    cost_code: costCode.trim() || null,
                                    ...(p.urgent
                                        ? { vendor_id: vendorId || null, amount: amount ? Number(amount) : null, lines: toInput(rows) }
                                        : {}),
                                }),
                            "Could not register it.",
                        )
                    }
                    className="dtg-btn-primary px-3 py-1.5 text-xs"
                >
                    {p.urgent ? "Register as approved" : "Register"}
                </button>
                {p.can.includes("return") && (
                    <button
                        type="button"
                        disabled={busy}
                        onClick={() => void prompted("Return to the requester?", "Say what they should change. It goes back to their draft.",
                            (note) => purchaseService.returnToRequester(p.id, note))}
                        className="dtg-btn-secondary px-3 py-1.5 text-xs"
                    >
                        <CornerUpLeft className="h-3.5 w-3.5" />
                        Return
                    </button>
                )}
                {p.can.includes("decline") && (
                    <button
                        type="button"
                        disabled={busy}
                        onClick={onDecline}
                        className="dtg-btn-ghost px-3 py-1.5 text-xs text-danger"
                    >
                        <X className="h-3.5 w-3.5" />
                        Decline
                    </button>
                )}
            </div>
        </div>
    );
}
