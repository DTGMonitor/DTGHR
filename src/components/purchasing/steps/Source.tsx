import { useEffect, useState } from "react";
import { Send } from "lucide-react";

import Alert from "@/components/ui/Alert";
import MoneyInput from "@/components/ui/MoneyInput";
import { purchaseService, type DocumentKind, type Purchase } from "@/services/purchaseService";
import { vendorService, type Vendor } from "@/services/vendorService";
import { TIER_LABEL, rp } from "../labels";
import LineEditor, { rowsFrom, toInput, type LineRow } from "../LineEditor";
import { AttachButton } from "../PurchaseFile";
import type { Run, Upload } from "../usePurchase";

/*
 * Sourcing: finance turns the requested items into what is actually bought,
 * chooses the vendor and the amount, and gathers the evidence the tier needs.
 * The quotes, the comparison sheet and the contract are asked for here, by
 * name.
 */

const DOCUMENTS: [DocumentKind, string, string][] = [
    ["quote", "Add a quote", "quote"],
    ["comparison", "Comparison sheet", "comparison sheet"],
    ["contract", "Contract", "contract"],
];

export default function SourceStep({ p, busy, run, upload }: { p: Purchase; busy: boolean; run: Run; upload: Upload }) {
    const [vendors, setVendors] = useState<Vendor[]>([]);
    const [vendorId, setVendorId] = useState(p.vendor?.id ?? "");
    const [amount, setAmount] = useState(String(p.approval_amount ?? p.estimated_total ?? ""));
    const [related, setRelated] = useState<"" | "yes" | "no">(p.related_party == null ? "" : p.related_party ? "yes" : "no");
    const [relatedNote, setRelatedNote] = useState(p.related_party_note ?? "");
    const [sole, setSole] = useState(p.sole_source ?? false);
    const [soleNote, setSoleNote] = useState(p.sole_source_note ?? "");
    const [shareholders, setShareholders] = useState(p.shareholders_informed_on ?? "");
    const [rows, setRows] = useState<LineRow[]>(() => rowsFrom(p));

    useEffect(() => {
        vendorService.list().then((res) => setVendors(res.data.items)).catch(() => undefined);
    }, [p.id]);

    const save = () =>
        run(
            () =>
                purchaseService.source(p.id, {
                    vendor_id: vendorId || null,
                    approval_amount: amount ? Number(amount) : null,
                    related_party: related === "" ? null : related === "yes",
                    related_party_note: relatedNote.trim() || null,
                    sole_source: sole,
                    sole_source_note: soleNote.trim() || null,
                    shareholders_informed_on: shareholders || null,
                    lines: toInput(rows),
                }),
            "Could not save that.",
        );

    const route = p.route;
    const missing = p.missing ?? [];
    const count = (k: DocumentKind) => p.documents.filter((d) => d.kind === k).length;
    const attached = DOCUMENTS.map(([k, , name]) => [count(k), name] as const)
        .filter(([n]) => n > 0)
        .map(([n, name]) => `${n} ${name}${n === 1 ? "" : "s"}`);

    return (
        <div className="dtg-panel space-y-4 px-5 py-5">
            <div>
                <p className="text-sm font-semibold text-paper">Lines, quotes, vendor and amount</p>
                <p className="mt-1 text-micro text-muted">
                    Turn the requested items into what is actually bought, attach the quotes, save, then send it for
                    approval.
                </p>
            </div>
            <LineEditor rows={rows} onChange={setRows} />
            <div className="grid gap-3 sm:grid-cols-2">
                <div>
                    <label className="dtg-label" htmlFor="source-vendor">Vendor</label>
                    <select id="source-vendor" value={vendorId} onChange={(e) => setVendorId(e.target.value)} className="dtg-input">
                        <option value="" className="bg-surface">Choose a vendor…</option>
                        {vendors.map((v) => (
                            <option key={v.id} value={v.id} className="bg-surface">{v.name}</option>
                        ))}
                    </select>
                </div>
                <div>
                    <label className="dtg-label" htmlFor="source-amount">Amount for approval</label>
                    <MoneyInput id="source-amount" value={amount} onChange={setAmount} className="dtg-input" />
                </div>
            </div>

            <div>
                <p className="dtg-label">Is anyone involved related to the vendor?</p>
                <div className="flex gap-3 text-sm text-paper-soft">
                    {(["no", "yes"] as const).map((v) => (
                        <label key={v} className="flex items-center gap-1.5">
                            <input type="radio" checked={related === v} onChange={() => setRelated(v)} />
                            {v === "no" ? "No" : "Yes"}
                        </label>
                    ))}
                </div>
                {related === "yes" && (
                    <textarea value={relatedNote} onChange={(e) => setRelatedNote(e.target.value)} rows={2}
                              placeholder="Who is related, and how" className="dtg-input mt-2" />
                )}
            </div>
            <div>
                <label className="flex items-center gap-2 text-sm text-paper-soft">
                    <input type="checkbox" checked={sole} onChange={(e) => setSole(e.target.checked)} className="h-3.5 w-3.5" />
                    Sole source (only one vendor can supply it)
                </label>
                {sole && (
                    <textarea value={soleNote} onChange={(e) => setSoleNote(e.target.value)} rows={2}
                              placeholder="Why only this vendor, and a price benchmark" className="dtg-input mt-2" />
                )}
            </div>
            {route?.tier === "contract" && (
                <div className="sm:max-w-xs">
                    <label className="dtg-label" htmlFor="source-shareholders">Shareholders informed on</label>
                    <input id="source-shareholders" type="date" value={shareholders} onChange={(e) => setShareholders(e.target.value)} className="dtg-input" />
                </div>
            )}

            <div>
                <p className="dtg-label">The evidence</p>
                <div className="flex flex-wrap items-center gap-2">
                    {DOCUMENTS.filter(([k]) => p.attachable.includes(k)).map(([k, label]) => (
                        <AttachButton key={k} kind={k} label={label} busy={busy} onPick={(kind, f) => void upload(kind, f)} />
                    ))}
                    <span className="text-micro text-muted">{attached.length > 0 ? `Attached: ${attached.join(", ")}.` : "Nothing attached yet."}</span>
                </div>
            </div>

            {route && (
                <p className="text-xs text-paper-soft">
                    Route: {rp(route.amount)}
                    {route.vendor_month > 0 && ` + ${rp(route.vendor_month)} already approved from this vendor this month`}{" "}
                    = <span className="font-semibold text-paper">{rp(route.route_value)}</span> → {TIER_LABEL[route.tier]}
                </p>
            )}
            {missing.length > 0 && <Alert tone="warning">Before it goes for approval: {missing.join(", ")}.</Alert>}
            <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy} onClick={() => void save()} className="dtg-btn-secondary px-3 py-1.5 text-xs">
                    Save
                </button>
                <button
                    type="button"
                    disabled={busy || missing.length > 0}
                    onClick={() => void run(() => purchaseService.sendForApproval(p.id), "Could not send it.")}
                    className="dtg-btn-primary px-3 py-1.5 text-xs"
                >
                    <Send className="h-3.5 w-3.5" />
                    Send for approval
                </button>
            </div>
        </div>
    );
}
