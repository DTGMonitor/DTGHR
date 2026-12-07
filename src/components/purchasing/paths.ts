import type { Purchase, PurchaseView } from "@/services/purchaseService";

/*
 * Where each view of a purchase lives.
 *
 *   /purchasing/requests/new    a new request
 *   /purchasing/requests/<id>   the requester's page
 *   /purchasing/register/<id>   the handling page: finance, the director, the approver
 *   /purchasing/check/<id>      the checker's page
 *
 * The lists stay on /purchasing, one tab per view.
 */

const SEGMENT: Record<PurchaseView, string> = { requester: "requests", full: "register", checker: "check" };
const TAB: Record<PurchaseView, string> = { requester: "mine", full: "register", checker: "check" };

export const NEW_REQUEST_PATH = "/purchasing/requests/new";

export const purchasePath = (view: PurchaseView, id: string) => `/purchasing/${SEGMENT[view]}/${id}`;

/** The list a page goes back to. */
export const listPath = (view: PurchaseView) => `/purchasing?tab=${TAB[view]}`;

/**
 * The page for a purchase when nothing says which one: a link from before the
 * pages existed (`/purchasing?open=<id>`). The first that applies:
 *
 *   1. their own draft                          -> the request page
 *   2. its checker, and the order is waiting    -> the check page
 *   3. finance, the director or the approver    -> the handling page
 *   4. its requester                            -> the request page
 *   5. its checker                              -> the check page
 */
export function viewFor(p: Pick<Purchase, "status" | "views">): PurchaseView | null {
    const holds = (v: PurchaseView) => p.views.includes(v);
    if (holds("requester") && p.status === "draft") return "requester";
    if (holds("checker") && p.status === "ordered") return "checker";
    if (holds("full")) return "full";
    if (holds("requester")) return "requester";
    if (holds("checker")) return "checker";
    return null;
}

export function pageFor(p: Pick<Purchase, "id" | "status" | "views">): string | null {
    const view = viewFor(p);
    return view ? purchasePath(view, p.id) : null;
}
