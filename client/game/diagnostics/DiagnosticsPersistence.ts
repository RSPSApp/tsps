import {
    DIAG_KEYS,
    DIAG_VERSION,
    type DiagnosticsHeartbeat,
    type DiagnosticsRecovery,
    type DiagnosticsSessionData,
    type DiagnosticsStorage,
} from "./DiagnosticsTypes";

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
export function serializeSessionForStorage(
    session: DiagnosticsSessionData,
    maxChars: number,
): string {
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
    return json;
}

export type AdoptedPriorSessions = {
    previous?: DiagnosticsSessionData;
    lastCrash?: DiagnosticsSessionData;
};

/**
 * Reads the prior page's active session. An unclean one (ended=false) gets a recovery marker and
 * is copied to lastCrash; a clean one only becomes previous, preserving any older crash.
 */
export function adoptPriorSessions(
    storage: DiagnosticsStorage | null,
    now: number,
): AdoptedPriorSessions {
    const previousStored = readStoredSession(storage, DIAG_KEYS.previous);
    const lastCrash = readStoredSession(storage, DIAG_KEYS.lastCrash);
    const active = readStoredSession(storage, DIAG_KEYS.active);
    if (!active) return { previous: previousStored, lastCrash };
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
        writeText(storage, DIAG_KEYS.lastCrash, JSON.stringify(active));
        writeText(storage, DIAG_KEYS.previous, JSON.stringify(active));
        return { previous: active, lastCrash: active };
    }
    writeText(storage, DIAG_KEYS.previous, JSON.stringify(active));
    return { previous: active, lastCrash };
}
