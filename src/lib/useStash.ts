import { useMemo } from "react";

/*
 * What someone was typing, kept for the rest of the browser session.
 *
 * A form on a page can be left in ways a form in a panel can't: the sidebar,
 * the back button, a reload, a mistyped address. The app's router can't hold
 * a navigation back, so the text is kept instead and put back when the person
 * returns to the same form.
 *
 * It lives in sessionStorage: per tab, gone when the tab closes, and cleared
 * on sign-out. Each entry is kept under the user's id, so one person never
 * gets another's text on a shared computer. Storage can be unavailable (a
 * private window, blocked site data); every read and write is wrapped, and a
 * form simply keeps nothing then.
 */

const PREFIX = "dtg:stash:";

const storage = (): Storage | null => {
    try {
        return window.sessionStorage;
    } catch {
        return null;
    }
};

const keyFor = (userId: string, key: string) => `${PREFIX}${userId}:${key}`;

export function readStash<T>(userId: string | undefined, key: string): T | null {
    if (!userId) return null;
    try {
        const raw = storage()?.getItem(keyFor(userId, key));
        return raw ? (JSON.parse(raw) as T) : null;
    } catch {
        return null;
    }
}

export function writeStash<T>(userId: string | undefined, key: string, value: T): void {
    if (!userId) return;
    try {
        storage()?.setItem(keyFor(userId, key), JSON.stringify(value));
    } catch {
        // Full, or not allowed: the form works without it.
    }
}

export function clearStash(userId: string | undefined, key: string): void {
    if (!userId) return;
    try {
        storage()?.removeItem(keyFor(userId, key));
    } catch {
        // Nothing to clear.
    }
}

/** Sign-out: everything kept in this tab, whoever typed it. */
export function clearAllStashes(): void {
    try {
        const s = storage();
        if (!s) return;
        const keys: string[] = [];
        for (let i = 0; i < s.length; i++) {
            const k = s.key(i);
            if (k?.startsWith(PREFIX)) keys.push(k);
        }
        keys.forEach((k) => s.removeItem(k));
    } catch {
        // Nothing to clear.
    }
}

/** The stash for one form: `key` names the form and the thing being edited. */
export function useStash<T>(userId: string | undefined, key: string) {
    return useMemo(
        () => ({
            read: () => readStash<T>(userId, key),
            write: (value: T) => writeStash(userId, key, value),
            clear: () => clearStash(userId, key),
        }),
        [userId, key],
    );
}
