import { FrameRecorder, RECORDER_LAYOUT, type RecorderState } from "./FrameRecorder";

/**
 * Keeps the last seconds of a `?profile` recording when the page dies without closing, as iOS
 * does when it ends a tab for using too much memory and then reloads it.
 *
 * Every few seconds the recent frames and the session timeline go to IndexedDB, which survives
 * the tab's process. A flag in localStorage is set while the page is open and cleared on
 * `pagehide`, which a normal reload, close or navigation fires and a killed process does not.
 * If the next visit with `?profile` finds the flag still set, the stored copy is offered.
 */
interface Saved {
    session: string;
    layout: string;
    savedAt: number;
    hidden: boolean;
    state: RecorderState;
}

export interface CrashStore {
    get(): Promise<Saved | undefined>;
    put(saved: Saved): Promise<void>;
}

export interface CrashFlag {
    get(): string | null;
    set(session: string): void;
    clear(): void;
}

export interface CrashDeps {
    store: CrashStore;
    flag: CrashFlag;
    /** Receives pagehide, pageshow and visibilitychange. */
    events: Pick<EventTarget, "addEventListener">;
    hidden(): boolean;
    every: (fn: () => void, ms: number) => unknown;
    now(): number;
    wall(): number;
    session: string;
}

/** How often the copy is written, and how much of the recording it holds. */
export const SAVE_EVERY_MS = 2_000;
export const SAVED_WINDOW_MS = 10_000;
/** Enough for 10 seconds at 120 Hz, and a bound on each write. */
const SAVED_FRAMES = 1_200;

export async function startCrashRecovery(recorder: FrameRecorder, deps: CrashDeps | undefined = browserDeps()) {
    if (!deps) return;
    const { store, flag, events, session } = deps;
    let previous: string | null = null;
    try {
        previous = flag.get();
        flag.set(session);
    } catch { return; } // Storage blocked: nothing to recover from, and nothing to compare later.
    // Read the old copy before the first write replaces it.
    const saved = await store.get().catch(() => undefined);
    if (previous && saved && saved.session === previous && saved.layout === RECORDER_LAYOUT && saved.state.starts.length) {
        const copy = FrameRecorder.from(saved.state);
        const end = saved.state.starts[saved.state.starts.length - 1] + 1;
        const crash = { savedAt: saved.savedAt, hidden: saved.hidden };
        recorder.crashed = { ...crash, trace: () => copy.snapshot(end, crash) };
    }

    let writing = false;
    const write = (hidden: boolean) => {
        if (writing) return;
        writing = true;
        const state = recorder.export(deps.now(), SAVED_WINDOW_MS, SAVED_FRAMES);
        store.put({ session, layout: RECORDER_LAYOUT, savedAt: deps.wall(), hidden, state })
            .catch(() => undefined).finally(() => { writing = false; });
    };
    deps.every(() => { if (!deps.hidden()) write(false); }, SAVE_EVERY_MS);
    // A tab in the background can be ended too, and then nothing more is drawn: keep the moment it left.
    events.addEventListener("visibilitychange", () => { if (deps.hidden()) write(true); });
    events.addEventListener("pagehide", () => { try { flag.clear(); } catch { /* ignore */ } });
    // Back from the back-forward cache: the page is open again.
    events.addEventListener("pageshow", e => {
        if ((e as PageTransitionEvent).persisted) try { flag.set(session); } catch { /* ignore */ }
    });
}

const FLAG_KEY = "tsps-profile-open";
const DB = "tsps-profile";
const STORE = "recording";
const RECORD = "last";

function browserDeps(): CrashDeps | undefined {
    if (typeof indexedDB === "undefined" || typeof localStorage === "undefined") return;
    let db: Promise<IDBDatabase> | undefined;
    const open = () => db ??= new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(DB, 1);
        request.onupgradeneeded = () => request.result.createObjectStore(STORE);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
    const run = <T>(mode: IDBTransactionMode, op: (store: IDBObjectStore) => IDBRequest) => open().then(d =>
        new Promise<T>((resolve, reject) => {
            const request = op(d.transaction(STORE, mode).objectStore(STORE));
            request.onsuccess = () => resolve(request.result as T);
            request.onerror = () => reject(request.error);
        }));
    return {
        store: {
            get: () => run<Saved | undefined>("readonly", s => s.get(RECORD)),
            put: saved => run<void>("readwrite", s => s.put(saved, RECORD)),
        },
        flag: {
            get: () => localStorage.getItem(FLAG_KEY),
            set: session => localStorage.setItem(FLAG_KEY, session),
            clear: () => localStorage.removeItem(FLAG_KEY),
        },
        events: window,
        hidden: () => document.hidden,
        every: (fn, ms) => setInterval(fn, ms),
        now: () => performance.now(),
        wall: () => Date.now(),
        session: Math.random().toString(36).slice(2) + Date.now().toString(36),
    };
}
