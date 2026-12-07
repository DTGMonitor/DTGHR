import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";

import Alert from "@/components/ui/Alert";
import Spinner from "@/components/ui/Spinner";

/* What the three purchase pages share: the way back to the list, and what shows before there is a purchase. */

export function BackLink({ to, children }: { to: string; children: React.ReactNode }) {
    return (
        <Link
            to={to}
            className="inline-flex items-center gap-1.5 text-micro font-semibold uppercase tracking-label text-teal-300 transition-colors hover:text-teal-100"
        >
            <ArrowLeft className="h-3.5 w-3.5" />
            {children}
        </Link>
    );
}

/**
 * Loading, not found, or failed. Not found covers a purchase that doesn't
 * exist and one the caller may not open on this page: the server doesn't say
 * which, and neither does the page.
 */
export function PageState({
    state,
    error,
    back,
    backLabel,
}: {
    state: "loading" | "missing" | "failed";
    error: string | null;
    back: string;
    backLabel: string;
}) {
    return (
        <div className="dtg-fade-in mx-auto max-w-3xl space-y-5">
            <BackLink to={back}>{backLabel}</BackLink>
            {state === "loading" ? (
                <div className="dtg-panel flex items-center gap-2.5 px-5 py-14 text-sm text-paper-soft">
                    <Spinner className="h-4 w-4 text-signal" />
                    Loading…
                </div>
            ) : state === "missing" ? (
                <div className="dtg-panel space-y-2 px-5 py-10 text-center">
                    <p className="text-base font-semibold text-paper">That purchase could not be found.</p>
                    <p className="text-sm text-paper-soft">
                        It may have been deleted, or it isn't yours to open from here.{" "}
                        <Link to={back} className="dtg-link">
                            Back to {backLabel.toLowerCase()}
                        </Link>
                    </p>
                </div>
            ) : (
                <Alert tone="danger">{error ?? "Could not load the purchase."}</Alert>
            )}
        </div>
    );
}
