import { useState } from "react";
import { AlertTriangle, Send } from "lucide-react";

import Alert from "@/components/ui/Alert";
import MoneyInput from "@/components/ui/MoneyInput";
import { purchaseService, type DocumentKind, type Purchase } from "@/services/purchaseService";
import { rp, todayISO } from "../labels";
import { AttachButton } from "../PurchaseFile";
import type { Run, Upload } from "../usePurchase";

/*
 * The three-way match: the order, what was received, and the vendor's
 * invoice. The invoice and the faktur pajak are asked for here, by name. A
 * clean match sends the payment to finance requests; an invoice above the
 * approved amount goes back to the approver first.
 */
export default function MatchStep({ p, busy, run, upload }: { p: Purchase; busy: boolean; run: Run; upload: Upload }) {
    const [number, setNumber] = useState("");
    const [date, setDate] = useState(todayISO());
    const [total, setTotal] = useState("");
    const [ppn, setPpn] = useState("");
    const [pph, setPph] = useState("");
    const [reviewNote, setReviewNote] = useState("");
    const net = (Number(total) || 0) - (Number(pph) || 0);
    const above = (Number(total) || 0) > (p.approved_amount ?? 0);
    const has = (k: DocumentKind) => p.documents.some((d) => d.kind === k);
    const shortLines = (p.lines ?? []).filter((l) => (l.qty_received ?? 0) < l.quantity);

    return (
        <div className="dtg-panel space-y-3 px-5 py-5">
            <p className="text-sm font-semibold text-paper">Match PO + GRN + invoice</p>
            {shortLines.length > 0 && (
                <Alert tone="warning">
                    Received less than ordered on: {shortLines.map((l) => `${l.description} (${l.qty_received ?? 0} of ${l.quantity})`).join(", ")}.
                </Alert>
            )}
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                <div>
                    <label className="dtg-label" htmlFor="match-number">Invoice number</label>
                    <input id="match-number" value={number} onChange={(e) => setNumber(e.target.value)} maxLength={60} className="dtg-input" />
                </div>
                <div>
                    <label className="dtg-label" htmlFor="match-date">Invoice date</label>
                    <input id="match-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="dtg-input" />
                </div>
                <div>
                    <label className="dtg-label" htmlFor="match-total">Invoice total (incl. PPN)</label>
                    <MoneyInput id="match-total" value={total} onChange={setTotal} className="dtg-input" />
                </div>
                <div>
                    <label className="dtg-label" htmlFor="match-ppn">PPN</label>
                    <MoneyInput id="match-ppn" value={ppn} onChange={setPpn} className="dtg-input" />
                </div>
                <div>
                    <label className="dtg-label" htmlFor="match-pph">PPh withheld</label>
                    <MoneyInput id="match-pph" value={pph} onChange={setPph} className="dtg-input" />
                </div>
                <div className="text-sm text-paper-soft">
                    <p className="dtg-label">Net payable</p>
                    <p className="font-mono text-paper">{rp(net)}</p>
                    <p className="text-micro text-muted">Approved {rp(p.approved_amount)}</p>
                </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
                {p.attachable.includes("invoice") && (
                    <AttachButton kind="invoice" label="Invoice" busy={busy} onPick={(k, f) => void upload(k, f)} />
                )}
                {p.attachable.includes("tax_invoice") && (
                    <AttachButton kind="tax_invoice" label="Faktur pajak" busy={busy} onPick={(k, f) => void upload(k, f)} />
                )}
                <span className="text-micro text-muted">
                    {has("invoice") ? "Invoice attached." : "No invoice yet."}
                    {Number(ppn) > 0 && (has("tax_invoice") ? " Faktur attached." : " No faktur yet: it is needed when there is PPN.")}
                </span>
            </div>
            {above ? (
                <div className="space-y-2">
                    <Alert tone="warning">
                        <AlertTriangle className="mr-1 inline h-3.5 w-3.5" />
                        The invoice is above the approved amount. Get a corrected invoice, or ask the approver to approve{" "}
                        {rp(Number(total))}.
                    </Alert>
                    {p.can.includes("ask_amount") && (
                        <>
                            <textarea value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} rows={2}
                                      placeholder="Why the amount is higher" className="dtg-input" />
                            <button
                                type="button"
                                disabled={busy || !reviewNote.trim()}
                                onClick={() => void run(() => purchaseService.askAmount(p.id, Number(total), reviewNote.trim()), "Could not ask the approver.")}
                                className="dtg-btn-secondary px-3 py-1.5 text-xs"
                            >
                                Ask the approver to approve {rp(Number(total))}
                            </button>
                        </>
                    )}
                </div>
            ) : (
                p.can.includes("match") && (
                    <button
                        type="button"
                        disabled={busy || !number.trim() || !total}
                        onClick={() =>
                            void run(
                                () =>
                                    purchaseService.match(p.id, {
                                        invoice_number: number.trim(),
                                        invoice_date: date,
                                        invoice_total: Number(total),
                                        ppn_amount: Number(ppn) || 0,
                                        pph_amount: Number(pph) || 0,
                                    }),
                                "Could not match it.",
                            )
                        }
                        className="dtg-btn-primary px-3 py-1.5 text-xs"
                    >
                        <Send className="h-3.5 w-3.5" />
                        Match and send for payment
                    </button>
                )
            )}
        </div>
    );
}
