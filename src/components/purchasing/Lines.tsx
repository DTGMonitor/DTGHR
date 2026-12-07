import type { Purchase } from "@/services/purchaseService";
import { LINE_TYPE, rp } from "./labels";

/*
 * Finance's purchase lines, read-only. `priced` is false on the checker's page.
 *
 * On a phone the type moves under the description, so the quantity and the
 * amount stay on the screen: the approver and the checker both read this
 * standing up.
 */
export default function Lines({ p, priced }: { p: Purchase; priced: boolean }) {
    return (
        <div>
            <p className="dtg-eyebrow">Lines</p>
            <div className="mt-2 overflow-x-auto">
                <table className="w-full text-left text-xs sm:min-w-[30rem]">
                    <thead className="text-micro uppercase tracking-label text-muted">
                        <tr className="border-b border-white/[0.08]">
                            <th className="hidden py-1.5 pr-3 font-semibold sm:table-cell">Type</th>
                            <th className="py-1.5 pr-3 font-semibold">Description</th>
                            <th className="py-1.5 pr-3 text-right font-semibold">Qty</th>
                            {p.grn_at && <th className="py-1.5 pr-3 text-right font-semibold">Received</th>}
                            {priced && <th className="py-1.5 text-right font-semibold">Amount</th>}
                        </tr>
                    </thead>
                    <tbody className="text-paper-soft">
                        {(p.lines ?? []).length === 0 && (
                            <tr>
                                <td colSpan={5} className="py-2 text-micro text-muted">
                                    No lines yet: finance writes them from the requested items when registering.
                                </td>
                            </tr>
                        )}
                        {(p.lines ?? []).map((l) => (
                            <tr key={l.id} className="border-b border-white/[0.04] align-top">
                                <td className="hidden py-1.5 pr-3 text-muted sm:table-cell">
                                    {LINE_TYPE[l.line_type].label}
                                    {l.asset_category && <span className="block text-micro">{l.asset_category.name}</span>}
                                </td>
                                <td className="py-1.5 pr-3">
                                    {l.description}
                                    <span className="block text-micro text-muted sm:hidden">
                                        {LINE_TYPE[l.line_type].label}
                                        {l.asset_category && ` · ${l.asset_category.name}`}
                                    </span>
                                    {l.specification && (
                                        <span className="block whitespace-pre-wrap text-micro text-muted">{l.specification}</span>
                                    )}
                                    {l.client_po && (
                                        <span className="block text-micro text-muted">
                                            For {l.client_po.client_name} PO {l.client_po.po_number}
                                        </span>
                                    )}
                                    {!l.client_po && l.client_ref && (
                                        <span className="block text-micro text-muted">For {l.client_ref}</span>
                                    )}
                                    {l.condition_note && <span className="block text-micro text-muted">{l.condition_note}</span>}
                                    {l.line_type === "asset" && p.grn_at && l.assets_registered !== undefined && (
                                        <span className="block text-micro text-muted">
                                            {l.assets_registered} of {l.qty_received ?? 0} registered by IT
                                        </span>
                                    )}
                                </td>
                                <td className="whitespace-nowrap py-1.5 pr-3 text-right font-mono">
                                    {l.quantity} {l.unit}
                                </td>
                                {p.grn_at && <td className="py-1.5 pr-3 text-right font-mono">{l.qty_received ?? "—"}</td>}
                                {priced && (
                                    <td className="whitespace-nowrap py-1.5 text-right font-mono">
                                        {rp(l.line_total)}
                                        <span className="block text-micro text-muted">@ {rp(l.unit_price)}</span>
                                    </td>
                                )}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
}
