import type { Purchase } from "@/services/purchaseService";
import { day, rp } from "./labels";

const esc = (s: unknown) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** The purchase order as a printable sheet, in its own window. */
export function printOrder(p: Purchase) {
    const w = window.open("", "_blank", "width=820,height=900");
    if (!w) return;
    const rows = (p.lines ?? [])
        .map(
            (l) => `<tr><td>${esc(l.description)}</td><td class="r">${esc(l.quantity)} ${esc(l.unit)}</td>
                    <td class="r">${esc(rp(l.unit_price))}</td><td class="r">${esc(rp(l.line_total))}</td></tr>`,
        )
        .join("");
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(p.order_number)}</title>
<style>
body{font-family:system-ui,sans-serif;color:#111;margin:40px;font-size:13px}
h1{font-size:20px;margin:0 0 4px} table{width:100%;border-collapse:collapse;margin-top:16px}
th,td{border-bottom:1px solid #ccc;padding:6px 4px;text-align:left} .r{text-align:right}
.meta{display:grid;grid-template-columns:1fr 1fr;gap:8px 24px;margin-top:16px} .muted{color:#555}
</style></head><body>
<h1>Purchase order ${esc(p.order_number)}</h1>
<p class="muted">PT DTGeotech · ${esc(p.reference)} · ${esc(day(p.ordered_at))}</p>
<div class="meta">
<div><b>Vendor</b><br>${esc(p.vendor?.name)}${p.vendor?.npwp ? `<br>NPWP ${esc(p.vendor.npwp)}` : ""}</div>
<div><b>For</b><br>${esc(p.title)}${p.needed_by ? `<br>Needed by ${esc(day(p.needed_by))}` : ""}</div>
</div>
<table><thead><tr><th>Item</th><th class="r">Qty</th><th class="r">Unit price</th><th class="r">Amount</th></tr></thead>
<tbody>${rows}</tbody>
<tfoot><tr><th colspan="3" class="r">Approved amount</th><th class="r">${esc(rp(p.approved_amount))}</th></tr></tfoot></table>
<p style="margin-top:24px">Approved by ${esc(p.approved_by_name ?? "—")}${p.approved_at ? ` on ${esc(day(p.approved_at))}` : ""}.
Delivery is checked by ${esc(p.checker?.name ?? "—")}. Payment only to the vendor's registered bank account.</p>
<script>window.onload=function(){window.print()}</script>
</body></html>`);
    w.document.close();
}
