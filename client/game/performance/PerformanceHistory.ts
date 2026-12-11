import type { PerformanceTier } from "./PerformancePolicy";

/**
 * Per-device performance memory. The Auto tier should not have to rediscover a phone on every
 * visit, and a tab that died before writing a clean end must not teach the next session that the
 * tier was fine.
 *
 * Storage is best-effort: private mode, disabled storage and quota errors all simply disable the
 * history. Nothing here may prevent the client from starting.
 */

const HISTORY_KEY = "osrs.performance.history.v4";
const TAB_KEY = "osrs.performance.tabId";
const SESSION_PREFIX = "osrs.performance.session.";
const SESSION_MAX_AGE_MS = 6 * 60 * 60 * 1000;

export interface PerformanceHistoryRecord {
    signature: string;
    tier: PerformanceTier;
    probeMs?: number;
    updatedAt: number;
    cleanSessions: number;
}

type HistoryStore = Record<string, PerformanceHistoryRecord>;

type SessionMarker = {
    at: number;
    clean: boolean;
};

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function storage(kind: "local" | "session"): StorageLike | undefined {
    try {
        return typeof globalThis !== "undefined" ? (globalThis as any)[kind === "local" ? "localStorage" : "sessionStorage"] : undefined;
    } catch {
        return undefined;
    }
}

function readJson<T>(store: StorageLike | undefined, key: string): T | undefined {
    try {
        const raw = store?.getItem(key);
        if (!raw) return undefined;
        return JSON.parse(raw) as T;
    } catch {
        return undefined;
    }
}

function writeJson(store: StorageLike | undefined, key: string, value: unknown): void {
    try {
        store?.setItem(key, JSON.stringify(value));
    } catch {}
}

function remove(store: StorageLike | undefined, key: string): void {
    try {
        store?.removeItem(key);
    } catch {}
}

function tabId(): string | undefined {
    const session = storage("session");
    if (!session) return undefined;
    let id = session.getItem(TAB_KEY);
    if (!id) {
        id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
        try {
            session.setItem(TAB_KEY, id);
        } catch {
            return undefined;
        }
    }
    return id;
}

function sessionKey(id: string): string {
    return `${SESSION_PREFIX}${id}`;
}

function readMarker(id: string): SessionMarker | undefined {
    return readJson<SessionMarker>(storage("local"), sessionKey(id));
}

function writeMarker(id: string, clean: boolean): void {
    writeJson(storage("local"), sessionKey(id), { at: Date.now(), clean } satisfies SessionMarker);
}

let sessionChecked = false;

/**
 * True when this tab left an unfinished session behind. The marker is consumed once per page
 * load so an ordinary policy refresh does not keep lowering the tier. Stale markers are ignored.
 */
export function consumeUncleanSession(now = Date.now()): boolean {
    if (sessionChecked) return false;
    sessionChecked = true;
    const id = tabId();
    if (!id) return false;
    const marker = readMarker(id);
    if (!marker) return false;
    if (marker.clean || !Number.isFinite(marker.at) || now - marker.at > SESSION_MAX_AGE_MS) {
        remove(storage("local"), sessionKey(id));
        return false;
    }
    remove(storage("local"), sessionKey(id));
    return true;
}

/** Starts the "session in progress" marker and arranges to clear it on a clean exit. */
export function markSessionStart(): void {
    const id = tabId();
    if (!id) return;
    writeMarker(id, false);
    installSessionLifecycle();
}

/** The tab is leaving or going to the background; this is a clean end, not a crash. */
export function markSessionClean(): void {
    const id = tabId();
    if (!id) return;
    remove(storage("local"), sessionKey(id));
}

let lifecycleInstalled = false;

function installSessionLifecycle(): void {
    if (lifecycleInstalled || typeof window === "undefined" || typeof document === "undefined") return;
    lifecycleInstalled = true;
    const clean = () => markSessionClean();
    window.addEventListener("pagehide", clean);
    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden" || document.hidden) clean();
    });
}

function readStore(): HistoryStore {
    return readJson<HistoryStore>(storage("local"), HISTORY_KEY) ?? {};
}

const TIERS: readonly PerformanceTier[] = ["minimum", "low", "medium", "high", "ultra"];

export function readPerformanceHistory(signature: string): PerformanceHistoryRecord | undefined {
    const record = readStore()[signature];
    if (!record || !TIERS.includes(record.tier) || typeof record.updatedAt !== "number") return undefined;
    return {
        ...record,
        cleanSessions: Number.isFinite(record.cleanSessions) ? record.cleanSessions : 0,
    };
}

export function writePerformanceHistory(record: PerformanceHistoryRecord): void {
    const store = readStore();
    // Keep the file small: only the most recently used signatures matter for Auto.
    const entries = Object.entries(store)
        .sort(([, a], [, b]) => b.updatedAt - a.updatedAt)
        .slice(0, 16);
    const next: HistoryStore = Object.fromEntries(entries);
    next[record.signature] = record;
    writeJson(storage("local"), HISTORY_KEY, next);
}

export function clearPerformanceHistory(signature?: string): void {
    if (signature === undefined) {
        remove(storage("local"), HISTORY_KEY);
        return;
    }
    const store = readStore();
    delete store[signature];
    writeJson(storage("local"), HISTORY_KEY, store);
}

/** Test seam: simulate a new page load while keeping the tab's stored marker. */
export function resetSessionMarkerCheckForTests(): void {
    sessionChecked = false;
}

export function resetPerformanceHistoryForTests(): void {
    lifecycleInstalled = false;
    sessionChecked = false;
    remove(storage("local"), HISTORY_KEY);
    const session = storage("session");
    remove(session, TAB_KEY);
    const local = storage("local");
    try {
        const keys: string[] = [];
        if (local && typeof (local as Storage).key === "function" && typeof (local as Storage).length === "number") {
            for (let i = 0; i < (local as Storage).length; i++) {
                const key = (local as Storage).key(i);
                if (key?.startsWith(SESSION_PREFIX)) keys.push(key);
            }
        }
        for (const key of keys) remove(local, key);
    } catch {}
}
