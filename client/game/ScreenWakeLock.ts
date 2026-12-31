import { isHandheldDevice } from "../common/utils/DeviceUtil";

/**
 * Official OSRS mobile keeps the display awake while the game activity is in the
 * foreground, and lets the device dim or lock once the game is no longer in front.
 *
 * Android does this in the launcher: `AndroidLauncher.onResume()` adds
 * `WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON` (value 128). The flag applies for
 * the whole resumed activity, including the login screen, and does not depend on
 * recent taps. `onPause()` leaves the foreground, so the normal screen timeout can
 * run again. The in-game AFK logout timer is separate and does not dim the screen.
 *
 * The browser equivalent is a screen wake lock held while this page is visible on a
 * handheld device, and released when the page is hidden, frozen, or left.
 */

type WakeLockSentinelLike = {
    released: boolean;
    release: () => Promise<void>;
    addEventListener: (type: "release", listener: () => void) => void;
};

type WakeLockLike = {
    request: (type: "screen") => Promise<WakeLockSentinelLike>;
};

export type ScreenWakeLockEnvironment = {
    enabled: boolean;
    document: Document;
    window: Window;
    wakeLock: WakeLockLike | null;
};

let installed = false;

function readWakeLock(nav: Navigator): WakeLockLike | null {
    const wakeLock = (nav as Navigator & { wakeLock?: WakeLockLike }).wakeLock;
    return wakeLock && typeof wakeLock.request === "function" ? wakeLock : null;
}

function pageIsVisible(doc: Document): boolean {
    return doc.visibilityState === "visible";
}

/**
 * Hold a screen wake lock while the handheld client is visible, matching the official
 * mobile client. Safe to call more than once. Returns a disposer for tests.
 */
export function installScreenWakeLock(
    env: Partial<ScreenWakeLockEnvironment> = {},
): () => void {
    const enabled = env.enabled ?? (typeof navigator !== "undefined" && isHandheldDevice);
    const doc = env.document ?? (typeof document !== "undefined" ? document : undefined);
    const win = env.window ?? (typeof window !== "undefined" ? window : undefined);
    const wakeLock =
        env.wakeLock !== undefined
            ? env.wakeLock
            : typeof navigator !== "undefined"
              ? readWakeLock(navigator)
              : null;

    if (!enabled || !doc || !win || !wakeLock) {
        return () => {};
    }
    if (!env.document && installed) {
        return () => {};
    }
    if (!env.document) installed = true;

    let sentinel: WakeLockSentinelLike | null = null;
    let wanting = true;
    let requestSerial = 0;
    let pending: Promise<void> | null = null;
    let pendingSerial = 0;
    let retryAfterPending = false;
    let gestureArmed = false;
    let releasing = false;

    const releaseHeld = async () => {
        const held = sentinel;
        sentinel = null;
        if (!held || held.released) return;
        releasing = true;
        try {
            await held.release();
        } catch {
            // The browser may already have dropped the lock with the page.
        } finally {
            releasing = false;
        }
    };

    const armGestureRetry = () => {
        if (gestureArmed || !wanting) return;
        gestureArmed = true;
        const retry = () => {
            gestureArmed = false;
            doc.removeEventListener("pointerdown", retry, true);
            doc.removeEventListener("touchstart", retry, true);
            doc.removeEventListener("keydown", retry, true);
            if (wanting && pageIsVisible(doc)) void acquire();
        };
        doc.addEventListener("pointerdown", retry, true);
        doc.addEventListener("touchstart", retry, true);
        doc.addEventListener("keydown", retry, true);
    };

    const acquire = (): Promise<void> => {
        if (!wanting || !pageIsVisible(doc) || sentinel) return Promise.resolve();
        if (pending) {
            // The page left and came back before this request settled. Its result will be
            // discarded, so ask again once it settles.
            if (pendingSerial !== requestSerial) retryAfterPending = true;
            return pending;
        }
        const serial = requestSerial;
        pendingSerial = serial;
        pending = (async () => {
            try {
                const lock = await wakeLock.request("screen");
                if (serial !== requestSerial || !wanting || !pageIsVisible(doc) || sentinel) {
                    try {
                        await lock.release();
                    } catch {
                        // Ignore a lock the page can no longer use.
                    }
                    return;
                }
                sentinel = lock;
                lock.addEventListener("release", () => {
                    if (sentinel === lock) sentinel = null;
                    // Reacquire only when the platform dropped a lock we still want.
                    // Our own release, a hidden page, or pagehide must stay released.
                    if (!releasing && wanting && pageIsVisible(doc)) void acquire();
                });
            } catch {
                // Some browsers require a user gesture, and a request fails while hidden
                // or while the battery saver blocks the lock. Retry on the next tap.
                if (!retryAfterPending && wanting && pageIsVisible(doc)) armGestureRetry();
            } finally {
                pending = null;
                if (retryAfterPending) {
                    retryAfterPending = false;
                    void acquire();
                }
            }
        })();
        return pending;
    };

    const drop = () => {
        requestSerial++;
        retryAfterPending = false;
        void releaseHeld();
    };

    const sync = () => {
        if (wanting && pageIsVisible(doc)) void acquire();
        else drop();
    };

    const onVisibility = () => sync();
    const onPageHide = () => drop();
    const onPageShow = () => sync();
    const onFreeze = () => drop();
    const onResume = () => sync();

    doc.addEventListener("visibilitychange", onVisibility);
    win.addEventListener("pagehide", onPageHide);
    win.addEventListener("pageshow", onPageShow);
    doc.addEventListener("freeze", onFreeze);
    doc.addEventListener("resume", onResume);
    sync();

    return () => {
        wanting = false;
        requestSerial++;
        retryAfterPending = false;
        doc.removeEventListener("visibilitychange", onVisibility);
        win.removeEventListener("pagehide", onPageHide);
        win.removeEventListener("pageshow", onPageShow);
        doc.removeEventListener("freeze", onFreeze);
        doc.removeEventListener("resume", onResume);
        void releaseHeld();
        if (!env.document) installed = false;
    };
}
