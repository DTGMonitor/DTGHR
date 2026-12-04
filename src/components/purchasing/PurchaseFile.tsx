import { useEffect, useRef, useState } from "react";
import { FileText, Paperclip, Trash2 } from "lucide-react";

import DocumentViewer from "@/components/contracts/DocumentViewer";
import { purchaseService, type DocumentKind, type Purchase, type PurchaseDocument } from "@/services/purchaseService";
import { DOC_KIND, day } from "./labels";

/*
 * The documents of one purchase.
 *
 * A step asks for its documents by name (AttachButton: one button, one kind).
 * Anything else goes through the chooser under the file, which offers only
 * the kinds the server lists in the copy's `attachable`: the page never
 * offers a kind the server would refuse.
 */

const ACCEPT = ".pdf,image/*,.doc,.docx,.xls,.xlsx";

/** One button for one kind of document. */
export function AttachButton({
    kind,
    label,
    busy,
    onPick,
    camera = false,
    accept = ACCEPT,
    className = "dtg-btn-secondary px-3 py-1.5 text-xs",
}: {
    kind: DocumentKind;
    label: string;
    busy?: boolean;
    onPick: (kind: DocumentKind, file: File) => void;
    /** Open the camera on a phone, for a delivery photo. */
    camera?: boolean;
    accept?: string;
    className?: string;
}) {
    const input = useRef<HTMLInputElement>(null);
    return (
        <>
            <input
                ref={input}
                type="file"
                accept={accept}
                capture={camera ? "environment" : undefined}
                className="hidden"
                onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) onPick(kind, file);
                }}
            />
            <button type="button" disabled={busy} onClick={() => input.current?.click()} className={className}>
                <Paperclip className="h-3.5 w-3.5" />
                {label}
            </button>
        </>
    );
}

/** On the requester's page nobody is asked for a kind, so only the urgent screenshot is named. */
export const requesterLabel = (d: PurchaseDocument) => (d.kind === "approval_evidence" ? "Approval screenshot" : null);

/** The documents themselves: open one to read it, remove one that is still yours to remove. */
export function FileList({
    purchaseId,
    documents,
    onRemove,
    label = (d) => DOC_KIND[d.kind],
    uploader = true,
    empty = "Nothing attached yet.",
}: {
    purchaseId: string;
    documents: PurchaseDocument[];
    onRemove?: (documentId: string) => void;
    /** The tag in front of each document: its kind, unless the page says otherwise. */
    label?: (d: PurchaseDocument) => string | null;
    /** Name who attached it. Off where every document is the reader's own. */
    uploader?: boolean;
    empty?: string | null;
}) {
    const [viewing, setViewing] = useState<PurchaseDocument | null>(null);
    return (
        <>
            <ul className="space-y-1">
                {documents.length === 0 && empty && <li className="text-micro text-muted">{empty}</li>}
                {documents.map((d) => (
                    <li key={d.id} className="flex flex-wrap items-center gap-2 text-xs">
                        <FileText className="h-3.5 w-3.5 text-muted" />
                        {label(d) && <span className="text-micro uppercase tracking-label text-muted">{label(d)}</span>}
                        <button
                            type="button"
                            onClick={() => setViewing(d)}
                            className="break-all text-left text-teal-200 underline-offset-2 hover:underline"
                        >
                            {d.filename}
                        </button>
                        <span className="text-micro text-muted">
                            {uploader && d.uploaded_by_name ? `${d.uploaded_by_name} · ` : ""}
                            {day(d.created_at)}
                        </span>
                        {d.can_delete && onRemove && (
                            <button type="button" aria-label={`Remove ${d.filename}`} onClick={() => onRemove(d.id)} className="text-muted hover:text-danger">
                                <Trash2 className="h-3.5 w-3.5" />
                            </button>
                        )}
                    </li>
                ))}
            </ul>
            {viewing && (
                <DocumentViewer
                    src={purchaseService.documentUrl(purchaseId, viewing.id)}
                    filename={viewing.filename}
                    contentType={viewing.content_type}
                    onClose={() => setViewing(null)}
                />
            )}
        </>
    );
}

/** The purchase file on the handling page, with "Attach other" for anything a step doesn't ask for. */
export default function PurchaseFile({
    p,
    busy,
    onUpload,
    onRemove,
}: {
    p: Purchase;
    busy: boolean;
    onUpload: (kind: DocumentKind, file: File) => void;
    onRemove: (documentId: string) => void;
}) {
    const kinds = p.attachable;
    const [kind, setKind] = useState<DocumentKind>(kinds.includes("other") ? "other" : (kinds[0] ?? "other"));
    useEffect(() => {
        if (kinds.length && !kinds.includes(kind)) setKind(kinds.includes("other") ? "other" : kinds[0]!);
    }, [kinds.join(",")]);

    return (
        <div>
            <p className="dtg-eyebrow">The purchase file</p>
            <div className="mt-1.5">
                <FileList purchaseId={p.id} documents={p.documents} onRemove={onRemove} />
            </div>
            {kinds.length > 0 && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                    <select
                        value={kind}
                        aria-label="Kind of document"
                        onChange={(e) => setKind(e.target.value as DocumentKind)}
                        className="dtg-input w-auto py-1.5 text-xs"
                    >
                        {kinds.map((k) => (
                            <option key={k} value={k} className="bg-surface">
                                {DOC_KIND[k]}
                            </option>
                        ))}
                    </select>
                    <AttachButton
                        kind={kind}
                        label="Attach other"
                        busy={busy}
                        onPick={onUpload}
                        camera={kind === "delivery_photo"}
                        className="dtg-btn-ghost px-3 py-1.5 text-xs"
                    />
                </div>
            )}
        </div>
    );
}
