import { useCallback, useEffect, useRef, useState } from "react";

import { useDialog } from "@/components/ui/Dialog";
import { purchaseService, type DocumentKind, type Purchase, type PurchaseView } from "@/services/purchaseService";
import { detail } from "./labels";

/*
 * One purchase, as one page sees it.
 *
 * The page names its view (requester, full or checker) and the server answers
 * with that view's copy, or "not found" when the caller may not have it. Every
 * action a page runs answers with the same view's copy, so the page never has
 * to ask again.
 */

/** Run an action that answers with the purchase; true when it went through. */
export type Run = (fn: () => Promise<{ data: Purchase }>, fallback: string) => Promise<boolean>;

/** Ask for a note or a reason, then run the action with it. */
export type Prompted = (
    title: string,
    body: string,
    fn: (note: string) => Promise<{ data: Purchase }>,
    opts?: { required?: boolean; danger?: boolean; confirmLabel?: string; cancelLabel?: string; suggestions?: string[] },
) => Promise<void>;

export type Upload = (kind: DocumentKind, file: File) => Promise<boolean>;

type State = "loading" | "ready" | "missing" | "failed";

export function usePurchase(id: string | undefined, view: PurchaseView) {
    const dialog = useDialog();
    const [purchase, setPurchase] = useState<Purchase | null>(null);
    const [state, setState] = useState<State>(id ? "loading" : "ready");
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    // The purchase the page already holds, so a change of address to the one
    // it has just created doesn't fetch it again.
    const held = useRef<string | null>(null);

    const adopt = useCallback((p: Purchase | null) => {
        held.current = p?.id ?? null;
        setPurchase(p);
        setState("ready");
    }, []);

    useEffect(() => {
        if (!id) {
            adopt(null);
            return;
        }
        if (held.current === id) return;
        let live = true;
        held.current = null;
        setPurchase(null);
        setError(null);
        setState("loading");
        purchaseService
            .get(id, view)
            .then((res) => live && adopt(res.data))
            .catch((e) => {
                if (!live) return;
                const status = (e as { response?: { status?: number } }).response?.status;
                // An id that isn't one reads as not found too: there is no such purchase.
                if (status === 404 || status === 400) setState("missing");
                else {
                    setError(detail(e, "Could not load the purchase."));
                    setState("failed");
                }
            });
        return () => {
            live = false;
        };
    }, [id, view, adopt]);

    const run: Run = async (fn, fallback) => {
        setBusy(true);
        try {
            const res = await fn();
            adopt(res.data);
            setError(null);
            return true;
        } catch (e) {
            setError(detail(e, fallback));
            return false;
        } finally {
            setBusy(false);
        }
    };

    const upload: Upload = (kind, file) =>
        run(() => purchaseService.upload(id!, kind, file, view), "Could not attach that file.");

    const removeDocument = (documentId: string) =>
        run(() => purchaseService.removeDocument(id!, documentId, view), "Could not remove it.");

    const prompted: Prompted = async (title, body, fn, opts = {}) => {
        const note = await dialog.prompt({
            title,
            body,
            multiline: true,
            required: opts.required ?? true,
            tone: opts.danger ? "danger" : undefined,
            confirmLabel: opts.confirmLabel,
            cancelLabel: opts.cancelLabel,
            suggestions: opts.suggestions,
        });
        if (note === null) return;
        await run(() => fn(note.trim()), "Could not do that.");
    };

    return { purchase, adopt, state, error, setError, busy, setBusy, run, upload, removeDocument, prompted };
}
