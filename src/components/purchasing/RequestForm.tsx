import { useEffect, useRef, useState } from "react";
import { FileText, Plus, Send, Trash2, X } from "lucide-react";

import Alert from "@/components/ui/Alert";
import { useDialog } from "@/components/ui/Dialog";
import { useStash } from "@/lib/useStash";
import {
    purchaseService,
    type DocumentKind,
    type Purchase,
    type PurchaseSettings,
    type RequestInput,
} from "@/services/purchaseService";
import { detail, rp } from "./labels";
import { AttachButton, FileList, requesterLabel } from "./PurchaseFile";

/*
 * A purchase request, in general terms: what is needed, how many, and why.
 * The requester doesn't price it, pick a vendor or write a specification --
 * finance does that when sourcing. A note on each item is where a preference
 * or a minimum need goes ("Logitech wireless", "at least 16 GB RAM"). The
 * form is the same for everyone, whatever their role.
 *
 * It is one page with everything on it. "Submit to finance" saves the
 * request, stores its files and submits it, in that order, and stops at the
 * first step that fails: the request is then a saved draft, and the page says
 * what went wrong.
 *
 * A file can't be stored before the request exists (its place in storage is
 * under the request's id), so on a new request the chosen files wait and go
 * up with the first save. On a saved draft a chosen file goes up at once.
 * Nobody is asked what kind of document a file is: one attached here is the
 * request's, and the one attached in the urgent section is the approval
 * screenshot.
 *
 * What is typed is kept for the browser session as it changes (useStash), so
 * leaving the page -- the sidebar, the back button, a reload -- loses
 * nothing. Coming back restores it and says so. Chosen files can't be kept;
 * the page names the ones to choose again.
 */

interface ItemRow {
    description: string;
    quantity: string;
    note: string;
}

interface Values {
    title: string;
    purpose: string;
    neededBy: string;
    urgent: boolean;
    channel: "whatsapp" | "phone";
    approvedAt: string;
    urgentNote: string;
    items: ItemRow[];
}

type RequesterKind = Extract<DocumentKind, "request" | "approval_evidence">;

/** A file chosen before the request exists: it waits for the first save. */
interface Waiting {
    key: number;
    kind: RequesterKind;
    file: File;
}

/** What is kept between visits: the text, and the names of files that could not be. */
interface Kept {
    values: Values;
    files: string[];
}

const blankItem = (): ItemRow => ({ description: "", quantity: "1", note: "" });

/** "2026-11-20T08:00" for a datetime-local field, in the browser's zone. */
const localDateTime = (iso: string | null | undefined) => {
    if (!iso) return "";
    const d = new Date(iso);
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const valuesOf = (p: Purchase | null): Values => ({
    title: p?.title ?? "",
    purpose: p?.purpose ?? "",
    neededBy: p?.needed_by ?? "",
    urgent: p?.urgent ?? false,
    channel: p?.urgent_detail?.channel ?? "whatsapp",
    approvedAt: localDateTime(p?.urgent_detail?.approved_at),
    urgentNote: p?.urgent_detail?.note ?? "",
    items: p?.items?.length
        ? p.items.map((i) => ({ description: i.description, quantity: String(i.quantity), note: i.note ?? "" }))
        : [blankItem()],
});

/** Something read back from storage is only trusted as far as its shape. */
const usable = (k: Kept | null): k is Kept =>
    Boolean(k && k.values && typeof k.values.title === "string" && Array.isArray(k.values.items) && k.values.items.length > 0);

export const requestStashKey = (id: string | undefined) => `purchase-request:${id ?? "new"}`;

export default function RequestForm({
    purchase,
    userId,
    settings,
    onChange,
    onSubmitted,
    onGone,
}: {
    /** The draft being changed, or null for a new request. */
    purchase: Purchase | null;
    userId: string | undefined;
    settings: PurchaseSettings | null;
    /** The draft was created or changed: saved, or a file attached or removed. */
    onChange: (p: Purchase) => void;
    onSubmitted: (p: Purchase) => void;
    /** Discarded or deleted: there is nothing left to show here. */
    onGone: () => void;
}) {
    const dialog = useDialog();
    const stash = useStash<Kept>(userId, requestStashKey(purchase?.id));

    // Read once, as the form opens: what was being typed here, if anything.
    const [opened] = useState(() => {
        const kept = stash.read();
        return usable(kept) ? kept : null;
    });
    const [v, setV] = useState<Values>(() => opened?.values ?? valuesOf(purchase));
    const [restored, setRestored] = useState<{ files: string[] } | null>(() => (opened ? { files: opened.files ?? [] } : null));
    const [dirty, setDirty] = useState(Boolean(opened));
    const [waiting, setWaiting] = useState<Waiting[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const nextKey = useRef(1);

    const patch = (change: Partial<Values>) => {
        setV((prev) => ({ ...prev, ...change }));
        setDirty(true);
        setNotice(null);
    };
    const setItem = (i: number, change: Partial<ItemRow>) =>
        patch({ items: v.items.map((row, k) => (k === i ? { ...row, ...change } : row)) });

    // Kept as it changes, so there is no moment at which leaving loses it.
    useEffect(() => {
        if (dirty) stash.write({ values: v, files: waiting.map((w) => w.file.name) });
    }, [dirty, v, waiting, stash]);

    const body = (): RequestInput => ({
        title: v.title.trim(),
        purpose: v.purpose.trim(),
        needed_by: v.neededBy || null,
        urgent: v.urgent,
        urgent_channel: v.urgent ? v.channel : null,
        urgent_approved_at: v.urgent && v.approvedAt ? new Date(v.approvedAt).toISOString() : null,
        urgent_note: v.urgent ? v.urgentNote.trim() : null,
        items: v.items
            .filter((row) => row.description.trim())
            .map((row) => ({
                description: row.description.trim(),
                quantity: Number(row.quantity) || 0,
                note: row.note.trim() || null,
            })),
    });

    /**
     * Save the request, then store the files that were waiting for it. Null
     * when the save itself was refused; otherwise the draft, and the files
     * that could not be stored.
     */
    const persist = async (): Promise<{ p: Purchase; failed: string[] } | null> => {
        if (!v.title.trim()) {
            setError("Say what is needed.");
            return null;
        }
        let p = purchase;
        if (!p || dirty) {
            try {
                p = (p ? await purchaseService.update(p.id, body()) : await purchaseService.create(body())).data;
            } catch (e) {
                setError(detail(e, "Could not save the request."));
                return null;
            }
        }
        stash.clear();
        setDirty(false);
        setRestored(null);

        const failed: string[] = [];
        for (const w of waiting) {
            try {
                p = (await purchaseService.upload(p.id, w.kind, w.file, "requester")).data;
            } catch (e) {
                failed.push(`${w.file.name} (${detail(e, "it could not be stored")})`);
            }
        }
        setWaiting([]);
        onChange(p);
        return { p, failed };
    };

    const notAttached = (failed: string[]) =>
        `${failed.length === 1 ? "This file" : "These files"} could not be attached: ${failed.join("; ")}`;

    const save = async () => {
        setBusy(true);
        setError(null);
        setNotice(null);
        try {
            const saved = await persist();
            if (!saved) return;
            if (saved.failed.length > 0) setError(`Saved as a draft. ${notAttached(saved.failed)}`);
            else setNotice("Draft saved. Submit it to finance when it's ready.");
        } finally {
            setBusy(false);
        }
    };

    /**
     * What would stop a submit, said before anything is sent: the server
     * refuses the same things, in its own words. A draft is saved without them.
     */
    const incomplete = (): string | null => {
        if (!v.title.trim()) return "Say what is needed.";
        if (!v.items.some((row) => row.description.trim())) return "Add at least one item.";
        if (!v.urgent) return null;
        if (!v.approvedAt) return "Say when the approver approved it.";
        if (new Date(v.approvedAt).getTime() > Date.now() + 5 * 60_000) return "The approval can't be in the future.";
        const screenshots =
            (purchase?.documents ?? []).filter((d) => d.kind === "approval_evidence").length +
            waiting.filter((w) => w.kind === "approval_evidence").length;
        if (v.channel === "whatsapp" && screenshots === 0) return "Attach the WhatsApp screenshot of the approval.";
        if (v.channel === "phone" && !v.urgentNote.trim()) return "Write a note of the call.";
        return null;
    };

    const submit = async () => {
        const stop = incomplete();
        if (stop) {
            setError(stop);
            setNotice(null);
            return;
        }
        setBusy(true);
        setError(null);
        setNotice(null);
        try {
            const saved = await persist();
            if (!saved) return;
            if (saved.failed.length > 0) {
                setError(`Saved as a draft, and not submitted. ${notAttached(saved.failed)} Attach again or carry on without, then submit.`);
                return;
            }
            try {
                onSubmitted((await purchaseService.submit(saved.p.id)).data);
            } catch (e) {
                setError(`Saved as a draft, and not submitted. ${detail(e, "Try again.")}`);
            }
        } finally {
            setBusy(false);
        }
    };

    const attach = (kind: DocumentKind, file: File) => {
        if (!purchase) {
            setWaiting((w) => [...w, { key: nextKey.current++, kind: kind as RequesterKind, file }]);
            setDirty(true);
            return;
        }
        void (async () => {
            setBusy(true);
            try {
                onChange((await purchaseService.upload(purchase.id, kind, file, "requester")).data);
                setError(null);
            } catch (e) {
                setError(`${file.name}: ${detail(e, "it could not be attached.")}`);
            } finally {
                setBusy(false);
            }
        })();
    };

    const detach = async (documentId: string) => {
        if (!purchase) return;
        setBusy(true);
        try {
            onChange((await purchaseService.removeDocument(purchase.id, documentId, "requester")).data);
            setError(null);
        } catch (e) {
            setError(detail(e, "Could not remove it."));
        } finally {
            setBusy(false);
        }
    };

    /** Back to what is saved (or to an empty form): the restored text goes. */
    const forget = () => {
        stash.clear();
        setV(valuesOf(purchase));
        setWaiting([]);
        setRestored(null);
        setDirty(false);
        setError(null);
    };

    const discard = async () => {
        if (dirty && !(await dialog.confirm({
            title: "Discard this request?",
            body: "What you typed here is not kept.",
            confirmLabel: "Discard",
            tone: "danger",
        }))) return;
        stash.clear();
        onGone();
    };

    const remove = async () => {
        if (!purchase) return;
        if (!(await dialog.confirm({
            title: "Delete this draft?",
            body: "The draft and its attachments are deleted.",
            confirmLabel: "Delete",
            tone: "danger",
        }))) return;
        setBusy(true);
        try {
            await purchaseService.remove(purchase.id);
            stash.clear();
            onGone();
        } catch (e) {
            setError(detail(e, "Could not delete it."));
            setBusy(false);
        }
    };

    const field = "dtg-input";
    const stored = purchase?.documents ?? [];
    const evidence =
        stored.filter((d) => d.kind === "approval_evidence").length + waiting.filter((w) => w.kind === "approval_evidence").length;
    const returned = purchase?.milestone.outcome === "returned";
    const returnedNote = returned ? purchase.milestone.note : null;
    const canAttach = (kind: RequesterKind) => !purchase || purchase.attachable.includes(kind);

    return (
        <div className="space-y-5">
            <p className="text-sm leading-relaxed text-paper-soft">
                Say what you need in general terms. Finance finds the vendor and the price.
                {settings && ` Anything up to ${rp(settings.petty_cash_limit)} is bought from petty cash and needs no request.`}
            </p>

            {returned && (
                <Alert tone="warning">
                    <p className="font-semibold">Returned to you{returnedNote ? ":" : "."}</p>
                    {returnedNote && <p className="mt-1 whitespace-pre-wrap">{returnedNote}</p>}
                    <p className="mt-1">Change your request and submit it again.</p>
                </Alert>
            )}
            {restored && (
                <Alert tone="info">
                    We put back what you were typing here.
                    {restored.files.length > 0 &&
                        ` Files aren't kept: choose ${restored.files.join(", ")} again.`}{" "}
                    <button type="button" onClick={forget} className="dtg-link">
                        Discard it
                    </button>
                </Alert>
            )}

            <section className="dtg-panel space-y-4 px-5 py-5 sm:px-6">
                <div>
                    <label className="dtg-label" htmlFor="request-title">What is needed</label>
                    <input id="request-title" value={v.title} onChange={(e) => patch({ title: e.target.value })} maxLength={200}
                           placeholder="e.g. Site kit for the Morowali job" className={field} />
                </div>
                <div>
                    <label className="dtg-label" htmlFor="request-purpose">Why it is needed</label>
                    <textarea id="request-purpose" value={v.purpose} onChange={(e) => patch({ purpose: e.target.value })} rows={3} className={field} />
                </div>
                <div className="sm:w-1/2">
                    <label className="dtg-label" htmlFor="request-needed-by">Needed by</label>
                    <input id="request-needed-by" type="date" value={v.neededBy} onChange={(e) => patch({ neededBy: e.target.value })} className={field} />
                </div>
            </section>

            <section className="dtg-panel space-y-3 px-5 py-5 sm:px-6">
                <p className="dtg-eyebrow">Items</p>
                {v.items.map((row, i) => (
                    <div key={i} className="dtg-panel-inset space-y-2 px-4 py-3">
                        <div className="grid grid-cols-[1fr_5.5rem_auto] items-end gap-2">
                            <div>
                                <label className="dtg-label" htmlFor={`request-item-${i}`}>Item</label>
                                <input id={`request-item-${i}`} value={row.description} onChange={(e) => setItem(i, { description: e.target.value })}
                                       maxLength={200} placeholder="e.g. monitor, peripherals, safety boots" className={field} />
                            </div>
                            <div>
                                <label className="dtg-label" htmlFor={`request-quantity-${i}`}>Quantity</label>
                                <input id={`request-quantity-${i}`} type="number" min={1} step="any" value={row.quantity}
                                       onChange={(e) => setItem(i, { quantity: e.target.value })} className={field} />
                            </div>
                            <button type="button" aria-label="Remove item" disabled={v.items.length === 1}
                                    onClick={() => patch({ items: v.items.filter((_, k) => k !== i) })}
                                    className="mb-3 text-muted hover:text-danger disabled:invisible">
                                <Trash2 className="h-4 w-4" />
                            </button>
                        </div>
                        <textarea value={row.note} onChange={(e) => setItem(i, { note: e.target.value })} rows={2} maxLength={1000}
                                  aria-label={`Note for item ${i + 1}`}
                                  placeholder="Note (optional): a preference or a minimum need, e.g. Logitech wireless, or at least 16 GB RAM"
                                  className={field} />
                    </div>
                ))}
                <button type="button" onClick={() => patch({ items: [...v.items, blankItem()] })} className="dtg-btn-ghost px-3 py-1.5 text-xs">
                    <Plus className="h-3.5 w-3.5" />
                    Add an item
                </button>
            </section>

            <section className="dtg-panel space-y-3 px-5 py-5 sm:px-6">
                <p className="dtg-eyebrow">Attachments</p>
                <p className="text-micro text-muted">
                    Optional: a specification sheet, a photo, a link saved as a PDF. Up to 10 MB each.
                </p>
                {purchase && stored.length > 0 && (
                    <FileList purchaseId={purchase.id} documents={stored} onRemove={(id) => void detach(id)}
                              label={requesterLabel} uploader={false} empty={null} />
                )}
                {waiting.length > 0 && (
                    <ul className="space-y-1">
                        {waiting.map((w) => (
                            <li key={w.key} className="flex flex-wrap items-center gap-2 text-xs">
                                <FileText className="h-3.5 w-3.5 text-muted" />
                                {w.kind === "approval_evidence" && (
                                    <span className="text-micro uppercase tracking-label text-muted">Approval screenshot</span>
                                )}
                                <span className="break-all text-paper">{w.file.name}</span>
                                <span className="text-micro text-muted">will be attached when you save</span>
                                <button type="button" aria-label={`Remove ${w.file.name}`}
                                        onClick={() => setWaiting(waiting.filter((x) => x.key !== w.key))} className="text-muted hover:text-danger">
                                    <X className="h-3.5 w-3.5" />
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
                {canAttach("request") && <AttachButton kind="request" label="Attach a file" busy={busy} onPick={attach} />}
            </section>

            <section className="dtg-panel space-y-3 px-5 py-5 sm:px-6">
                <label className="flex items-start gap-2 text-sm text-paper">
                    <input type="checkbox" checked={v.urgent} onChange={(e) => patch({ urgent: e.target.checked })} className="mt-1 h-3.5 w-3.5" />
                    Urgent: the approver has already said yes by WhatsApp or phone
                </label>
                {v.urgent && (
                    <>
                        <div className="grid gap-3 sm:grid-cols-2">
                            <div>
                                <label className="dtg-label" htmlFor="request-urgent-how">How</label>
                                <select id="request-urgent-how" value={v.channel} onChange={(e) => patch({ channel: e.target.value as "whatsapp" | "phone" })} className={field}>
                                    <option value="whatsapp" className="bg-surface">WhatsApp</option>
                                    <option value="phone" className="bg-surface">Phone call</option>
                                </select>
                            </div>
                            <div>
                                <label className="dtg-label" htmlFor="request-urgent-when">When it was approved</label>
                                <input id="request-urgent-when" type="datetime-local" value={v.approvedAt} onChange={(e) => patch({ approvedAt: e.target.value })} className={field} />
                            </div>
                        </div>
                        <div>
                            <label className="dtg-label" htmlFor="request-urgent-note">{v.channel === "phone" ? "Note of the call" : "Note (optional)"}</label>
                            <textarea id="request-urgent-note" value={v.urgentNote} onChange={(e) => patch({ urgentNote: e.target.value })} rows={2} className={field} />
                        </div>
                        {v.channel === "whatsapp" ? (
                            <div className="flex flex-wrap items-center gap-2">
                                {canAttach("approval_evidence") && (
                                    <AttachButton kind="approval_evidence" label="Attach the screenshot" accept="image/*,.pdf" busy={busy} onPick={attach} />
                                )}
                                <span className="text-micro text-muted">
                                    {evidence > 0
                                        ? `${evidence} screenshot${evidence === 1 ? "" : "s"} attached.`
                                        : "The WhatsApp screenshot of the approval. It is needed to submit."}
                                </span>
                            </div>
                        ) : (
                            <p className="text-micro text-muted">Write down what was agreed on the call.</p>
                        )}
                        <p className="text-micro text-muted">
                            Submit within 24 hours of the approval, or it is marked as a late entry.
                        </p>
                    </>
                )}
            </section>

            {error && <Alert tone="danger">{error}</Alert>}
            {notice && <Alert tone="success">{notice}</Alert>}

            <div className="flex flex-wrap items-center gap-2">
                <button type="button" disabled={busy} onClick={() => void submit()} className="dtg-btn-primary">
                    <Send className="h-4 w-4" />
                    Submit to finance
                </button>
                <button type="button" disabled={busy} onClick={() => void save()} className="dtg-btn-secondary">
                    Save draft
                </button>
                {purchase ? (
                    purchase.can.includes("delete") && (
                        <button type="button" disabled={busy} onClick={() => void remove()} className="dtg-btn-ghost px-3 py-2 text-sm text-danger">
                            Delete draft
                        </button>
                    )
                ) : (
                    <button type="button" disabled={busy} onClick={() => void discard()} className="dtg-btn-ghost px-3 py-2 text-sm">
                        Discard
                    </button>
                )}
            </div>
        </div>
    );
}
