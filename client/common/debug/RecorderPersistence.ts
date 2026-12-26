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
    delete(): Promise<void>;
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

    // One change of the stored copy at a time, so a discard and a write cannot overtake each other.
    let changing: Promise<void> | undefined;
    const change = (op: () => Promise<void>) => {
        const current: Promise<void> = op().catch(() => undefined).finally(() => { if (changing === current) changing = undefined; });
        return changing = current;
    };
    /** The stored copy is this visit's own: nothing of the crashed one is left. */
    let replaced = false;
    const discard = () => {
        recorder.crashed = undefined;
        const pending = changing;
        return change(async () => {
            await pending;
            if (!replaced) await store.delete();
        });
    };
    if (previous && saved && saved.session === previous && saved.layout === RECORDER_LAYOUT && saved.state.starts.length) {
        const copy = FrameRecorder.from(saved.state);
        const end = saved.state.starts[saved.state.starts.length - 1] + 1;
        const crash = { savedAt: saved.savedAt, hidden: saved.hidden };
        recorder.crashed = { ...crash, trace: () => copy.snapshot(end, crash), discard };
    }

    const write = (hidden: boolean) => {
        if (changing) return;
        const state = recorder.export(deps.now(), SAVED_WINDOW_MS, SAVED_FRAMES);
        void change(async () => {
            await store.put({ session, layout: RECORDER_LAYOUT, savedAt: deps.wall(), hidden, state });
            replaced = true;
        });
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

/**
 * The copy in IndexedDB. A browser can close the connection while the page stays open (iOS does to a suspended tab), so
 * one that failed is opened again: at once if it was an older one, else at the next call.
 */
export function crashStore(factory: IDBFactory): CrashStore {
    let db: Promise<IDBDatabase> | undefined;
    const open = () => {
        if (db) return db;
        const opening: Promise<IDBDatabase> = new Promise<IDBDatabase>((resolve, reject) => {
            const request = factory.open(DB, 1);
            request.onupgradeneeded = () => request.result.createObjectStore(STORE);
            request.onsuccess = () => {
                request.result.onclose = () => forget(opening);
                resolve(request.result);
            };
            request.onerror = () => reject(request.error);
        });
        return db = opening;
    };
    const forget = (connection: Promise<IDBDatabase>) => {
        if (db !== connection) return;
        db = undefined;
        connection.then(d => d.close()).catch(() => undefined);
    };
    const attempt = <T>(connection: Promise<IDBDatabase>, mode: IDBTransactionMode, op: (store: IDBObjectStore) => IDBRequest) =>
        connection.then(d => new Promise<T>((resolve, reject) => {
            const transaction = d.transaction(STORE, mode);
            const request = op(transaction.objectStore(STORE));
            // Only a finished transaction is stored; one cut off by a lost connection or a full disk aborts.
            transaction.oncomplete = () => resolve(request.result as T);
            transaction.onabort = () => reject(transaction.error);
        }));
    const run = async <T>(mode: IDBTransactionMode, op: (store: IDBObjectStore) => IDBRequest): Promise<T> => {
        const reused = db !== undefined, connection = open();
        try {
            return await attempt<T>(connection, mode, op);
        } catch (error) {
            forget(connection);
            if (!reused) throw error;
        }
        const fresh = open();
        return attempt<T>(fresh, mode, op).catch(error => { forget(fresh); throw error; });
    };
    return {
        get: () => run<Saved | undefined>("readonly", s => s.get(RECORD)),
        put: saved => run<void>("readwrite", s => s.put(saved, RECORD)),
        delete: () => run<void>("readwrite", s => s.delete(RECORD)),
    };
}

function browserDeps(): CrashDeps | undefined {
    if (typeof indexedDB === "undefined" || typeof localStorage === "undefined") return;
    return {
        store: crashStore(indexedDB),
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
