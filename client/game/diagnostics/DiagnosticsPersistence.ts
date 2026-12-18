import {
    DIAG_KEYS,
    DIAG_VERSION,
    MAX_RETAINED_CRASHES,
    type DiagnosticsHeartbeat,
    type DiagnosticsRecovery,
    type DiagnosticsSessionData,
    type DiagnosticsStorage,
} from "./DiagnosticsTypes";

const MAX_CRASH_SNAPSHOT_CHARS = 250_000;
const MAX_CRASHES_TOTAL_CHARS = 1_200_000;

export function writeText(storage: DiagnosticsStorage | null, key: string, value: string): boolean {
    if (!storage) return false;
    try {
        storage.setItem(key, value);
        return true;
    } catch {
        return false;
    }
}

export function removeText(storage: DiagnosticsStorage | null, key: string): void {
    if (!storage) return;
    try {
        storage.removeItem(key);
    } catch {}
}

export function isSessionData(value: unknown): value is DiagnosticsSessionData {
    if (!value || typeof value !== "object") return false;
    const session = value as Partial<DiagnosticsSessionData>;
    return (
        session.v === DIAG_VERSION &&
        typeof session.id === "string" &&
        typeof session.startedAt === "number" &&
        Array.isArray(session.events) &&
        Array.isArray(session.phases) &&
        Array.isArray(session.samples)
    );
}

export function readStoredSession(
    storage: DiagnosticsStorage | null,
    key: string,
): DiagnosticsSessionData | undefined {
    if (!storage) return undefined;
    try {
        const raw = storage.getItem(key);
        if (!raw) return undefined;
        const parsed: unknown = JSON.parse(raw);
        return isSessionData(parsed) ? parsed : undefined;
    } catch {
        return undefined;
    }
}

export function readStoredHeartbeat(
    storage: DiagnosticsStorage | null,
    id: string,
): DiagnosticsHeartbeat | undefined {
    if (!storage) return undefined;
    try {
        const raw = storage.getItem(DIAG_KEYS.heartbeat);
        if (!raw) return undefined;
        const parsed = JSON.parse(raw) as { id?: unknown; heartbeat?: DiagnosticsHeartbeat };
        return parsed.id === id && parsed.heartbeat ? parsed.heartbeat : undefined;
    } catch {
        return undefined;
    }
}

/** Trims the oldest events/samples/phases until the snapshot fits the character budget. */
export function trimSessionForStorage(
    session: DiagnosticsSessionData,
    maxChars: number,
): DiagnosticsSessionData {
    const events = session.events.slice();
    const samples = session.samples.slice();
    const phases = session.phases.slice();
    const snapshot: DiagnosticsSessionData = { ...session, events, samples, phases };
    let json = JSON.stringify(snapshot);
    while (json.length > maxChars) {
        if (events.length > 20) {
            events.splice(0, Math.max(1, Math.ceil(events.length * 0.25)));
        } else if (samples.length > 10) {
            samples.splice(0, Math.max(1, Math.ceil(samples.length * 0.25)));
        } else if (phases.length > 5) {
            phases.splice(0, Math.max(1, Math.ceil(phases.length * 0.25)));
        } else if (events.length > 0) {
            events.shift();
        } else if (samples.length > 0) {
            samples.shift();
        } else {
            break;
        }
        json = JSON.stringify(snapshot);
    }
    return snapshot;
}

export function serializeSessionForStorage(
    session: DiagnosticsSessionData,
    maxChars: number,
): string {
    return JSON.stringify(trimSessionForStorage(session, maxChars));
}

export function readStoredCrashes(storage: DiagnosticsStorage | null): DiagnosticsSessionData[] {
    if (!storage) return [];
    let crashes: DiagnosticsSessionData[] = [];
    try {
        const raw = storage.getItem(DIAG_KEYS.crashes);
        if (raw) {
            const parsed: unknown = JSON.parse(raw);
            if (Array.isArray(parsed)) {
                crashes = parsed.filter(isSessionData);
            }
        }
    } catch {}
    if (crashes.length === 0) {
        // Migrate the pre-ring single-crash key once.
        const legacy = readStoredSession(storage, DIAG_KEYS.lastCrash);
        if (legacy) crashes = [legacy];
    }
    const seen = new Set<string>();
    return crashes
        .filter((session) => {
            if (seen.has(session.id)) return false;
            seen.add(session.id);
            return true;
        })
        .slice(0, MAX_RETAINED_CRASHES);
}

function serializeCrashesForStorage(
    crashes: readonly DiagnosticsSessionData[],
    maxCrashes: number,
    maxTotalChars: number,
): string {
    let kept = crashes
        .slice(0, maxCrashes)
        .map((session) => trimSessionForStorage(session, MAX_CRASH_SNAPSHOT_CHARS));
    let json = JSON.stringify(kept);
    while (json.length > maxTotalChars && kept.length > 1) {
        kept = kept.slice(0, -1);
        json = JSON.stringify(kept);
    }
    if (json.length > maxTotalChars && kept.length === 1) {
        kept = [trimSessionForStorage(kept[0], Math.max(20_000, maxTotalChars - 2_000))];
        json = JSON.stringify(kept);
    }
    return json;
}

function writeStoredCrashes(
    storage: DiagnosticsStorage | null,
    crashes: readonly DiagnosticsSessionData[],
    maxCrashes: number,
): DiagnosticsSessionData[] {
    let kept = crashes.slice(0, maxCrashes);
    while (kept.length > 0) {
        const json = serializeCrashesForStorage(kept, maxCrashes, MAX_CRASHES_TOTAL_CHARS);
        if (writeText(storage, DIAG_KEYS.crashes, json)) {
            removeText(storage, DIAG_KEYS.lastCrash);
            return kept;
        }
        // Quota tight: drop the oldest retained crash and try again.
        kept = kept.slice(0, -1);
    }
    removeText(storage, DIAG_KEYS.crashes);
    removeText(storage, DIAG_KEYS.lastCrash);
    return [];
}

export type AdoptedPriorSessions = {
    previous?: DiagnosticsSessionData;
    crashes: DiagnosticsSessionData[];
};

/**
 * Reads the prior page's active session and retained crashes. An unclean active session gets a
 * recovery marker, is added to the front of the crash ring (newest first) and becomes previous;
 * a clean one only becomes previous, preserving the crash ring.
 */
export function adoptPriorSessions(
    storage: DiagnosticsStorage | null,
    now: number,
    maxCrashes = MAX_RETAINED_CRASHES,
): AdoptedPriorSessions {
    const previousStored = readStoredSession(storage, DIAG_KEYS.previous);
    const crashes = readStoredCrashes(storage);
    const active = readStoredSession(storage, DIAG_KEYS.active);
    if (!active) return { previous: previousStored, crashes };
    if (!active.ended) {
        const liveHeartbeat = readStoredHeartbeat(storage, active.id);
        const lastHeartbeatAt = liveHeartbeat?.at ?? active.heartbeat?.at;
        const lastElapsedMs = liveHeartbeat?.elapsed ?? active.heartbeat?.elapsed;
        const recovery: DiagnosticsRecovery = {
            detectedAt: now,
            reason: "unclean-shutdown",
            lastHeartbeatAt,
            lastElapsedMs,
            silentMs:
                lastHeartbeatAt !== undefined ? Math.max(0, now - lastHeartbeatAt) : undefined,
        };
        active.recovery = recovery;
        const next = [active, ...crashes.filter((session) => session.id !== active.id)].slice(
            0,
            maxCrashes,
        );
        const kept = writeStoredCrashes(storage, next, maxCrashes);
        writeText(storage, DIAG_KEYS.previous, JSON.stringify(active));
        return { previous: active, crashes: kept };
    }
    writeText(storage, DIAG_KEYS.previous, JSON.stringify(active));
    return { previous: active, crashes };
}
