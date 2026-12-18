import { buildSessionDigest, serializeDigestForStorage } from "./DiagnosticsDigest";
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

export function readStoredDigest(storage: DiagnosticsStorage | null): DiagnosticsSessionData | undefined {
    if (!storage) return undefined;
    try {
        const raw = storage.getItem(DIAG_KEYS.lastDigest);
        if (!raw) return undefined;
        const parsed: unknown = JSON.parse(raw);
        return isSessionData(parsed) ? parsed : undefined;
    } catch {
        return undefined;
    }
}

export function writeStoredDigest(
    storage: DiagnosticsStorage | null,
    session: DiagnosticsSessionData,
): boolean {
    if (!storage) return false;
    return writeText(storage, DIAG_KEYS.lastDigest, serializeDigestForStorage(session));
}

/** Trims the oldest events/samples/phases until the snapshot fits the character budget. */
export function trimSessionForStorage(
    session: DiagnosticsSessionData,
    maxChars: number,
): DiagnosticsSessionData {
    const events = session.events.slice();
    const samples = session.samples.slice();
    const phases = session.phases.slice();
    const crumbs = session.crumbs?.slice();
    const snapshot: DiagnosticsSessionData = {
        ...session,
        events,
        samples,
        phases,
        ...(crumbs ? { crumbs } : {}),
    };
    let json = JSON.stringify(snapshot);
    while (json.length > maxChars) {
        if (events.length > 20) {
            events.splice(0, Math.max(1, Math.ceil(events.length * 0.25)));
        } else if (samples.length > 10) {
            samples.splice(0, Math.max(1, Math.ceil(samples.length * 0.25)));
        } else if (phases.length > 5) {
            phases.splice(0, Math.max(1, Math.ceil(phases.length * 0.25)));
        } else if (crumbs && crumbs.length > 10) {
            crumbs.splice(0, Math.max(1, Math.ceil(crumbs.length * 0.25)));
        } else if (events.length > 0) {
            events.shift();
        } else if (samples.length > 0) {
            samples.shift();
        } else if (phases.length > 0) {
            phases.shift();
        } else if (crumbs && crumbs.length > 0) {
            crumbs.shift();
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

function serializeCompactCrashes(
    crashes: readonly DiagnosticsSessionData[],
    maxChars: number,
): string {
    let digests = crashes.map((session) => buildSessionDigest(session, maxChars));
    let json = JSON.stringify(digests);
    while (json.length > maxChars * 5 && digests.length > 1) {
        digests = digests.slice(0, -1);
        json = JSON.stringify(digests);
    }
    return json;
}

function writeStoredCrashes(
    storage: DiagnosticsStorage | null,
    crashes: readonly DiagnosticsSessionData[],
    maxCrashes: number,
): DiagnosticsSessionData[] {
    const original = crashes.slice(0, maxCrashes);
    if (!storage) return original;
    // 1. Full retained snapshots within the usual budget.
    if (original.length > 0) {
        const full = serializeCrashesForStorage(original, maxCrashes, MAX_CRASHES_TOTAL_CHARS);
        if (writeText(storage, DIAG_KEYS.crashes, full)) {
            removeText(storage, DIAG_KEYS.lastCrash);
            return original;
        }
        // 2. Quota tight: retry with compact crash digests instead of deleting the ring.
        for (const digestBudget of [28_000, 12_000]) {
            const json = serializeCompactCrashes(original, digestBudget);
            if (writeText(storage, DIAG_KEYS.crashes, json)) {
                removeText(storage, DIAG_KEYS.lastCrash);
                return original;
            }
        }
        // 3. Even a single crash digest may need to be smaller. Keep the newest and never
        // erase an older stored crash key just because this write failed.
        for (const budget of [12_000, 6_000]) {
            const newest = buildSessionDigest(original[0], budget);
            if (writeText(storage, DIAG_KEYS.crashes, JSON.stringify([newest]))) {
                removeText(storage, DIAG_KEYS.lastCrash);
                return original;
            }
        }
    }
    return original;
}

function sessionIsNewer(a: DiagnosticsSessionData, b: DiagnosticsSessionData): boolean {
    if (a.startedAt !== b.startedAt) return a.startedAt > b.startedAt;
    const ae = a.heartbeat?.elapsed ?? 0;
    const be = b.heartbeat?.elapsed ?? 0;
    if (ae !== be) return ae > be;
    const aLast = a.events[a.events.length - 1]?.t ?? -1;
    const bLast = b.events[b.events.length - 1]?.t ?? -1;
    return aLast > bLast;
}

function mergeDigestIntoSession(session: DiagnosticsSessionData, digest: DiagnosticsSessionData): void {
    const newer = sessionIsNewer(session, digest);
    if (newer) {
        session.env = { ...session.env, ...digest.env };
        session.heartbeat = { ...session.heartbeat, ...digest.heartbeat };
        session.summary = { ...session.summary, ...digest.summary };
        if (digest.events.length > 0) session.events = digest.events;
        if (digest.samples.length > 0) session.samples = digest.samples;
        if (digest.phases.length > 0) session.phases = digest.phases;
        if (digest.crumbs) session.crumbs = digest.crumbs;
        return;
    }
    // The full active snapshot is newer: only use the digest to fill gaps a trimmed snapshot
    // may have lost.
    session.env = { ...digest.env, ...session.env };
    session.summary = { ...digest.summary, ...session.summary };
    if (session.events.length === 0 && digest.events.length > 0) session.events = digest.events;
    if (session.samples.length === 0 && digest.samples.length > 0) session.samples = digest.samples;
    if (session.phases.length === 0 && digest.phases.length > 0) session.phases = digest.phases;
    if ((!session.crumbs || session.crumbs.length === 0) && digest.crumbs?.length) {
        session.crumbs = digest.crumbs;
    }
}

function buildRecovery(
    storage: DiagnosticsStorage | null,
    session: DiagnosticsSessionData,
    now: number,
): DiagnosticsRecovery {
    const liveHeartbeat = readStoredHeartbeat(storage, session.id);
    const sessionHeartbeat = session.heartbeat;
    const heartbeat =
        liveHeartbeat && (!sessionHeartbeat || (liveHeartbeat.at ?? 0) >= (sessionHeartbeat.at ?? 0))
            ? liveHeartbeat
            : sessionHeartbeat;
    const lastHeartbeatAt = heartbeat?.at;
    const lastElapsedMs = heartbeat?.elapsed;
    const silentMs = lastHeartbeatAt !== undefined ? Math.max(0, now - lastHeartbeatAt) : undefined;
    const hiddenAtLastHeartbeat =
        heartbeat?.hidden === true || heartbeat?.visibilityState === "hidden";
    const hiddenSince = heartbeat?.hiddenSince ?? session.hiddenSince;
    const lastVisibleAt = heartbeat?.lastVisibleAt ?? session.lastVisibleAt;
    const hiddenMs =
        (session.hiddenMs ?? 0) +
        (hiddenSince !== undefined ? Math.max(0, now - hiddenSince) : 0);
    const hiddenAtOrBeforeHeartbeat =
        hiddenAtLastHeartbeat ||
        (hiddenSince !== undefined && (hiddenMs >= 30_000 || (silentMs ?? 0) >= 30_000));
    return {
        detectedAt: now,
        reason: "unclean-shutdown",
        classification: hiddenAtOrBeforeHeartbeat ? "background-eviction" : "foreground-unclean",
        hiddenAtLastHeartbeat,
        hiddenMs,
        lastVisibleAt,
        lastHeartbeatAt,
        lastElapsedMs,
        silentMs,
    };
}

export type AdoptedPriorSessions = {
    previous?: DiagnosticsSessionData;
    crashes: DiagnosticsSessionData[];
};

/**
 * Reads the prior page's active session, compact digest and retained crashes. An unclean session
 * gets a recovery marker and is added to the front of the crash ring (newest first). The compact
 * digest covers a missing or trimmed active snapshot when storage quota was tight.
 */
export function adoptPriorSessions(
    storage: DiagnosticsStorage | null,
    now: number,
    maxCrashes = MAX_RETAINED_CRASHES,
): AdoptedPriorSessions {
    const previousStored = readStoredSession(storage, DIAG_KEYS.previous);
    let crashes = readStoredCrashes(storage);
    const active = readStoredSession(storage, DIAG_KEYS.active);
    const digest = readStoredDigest(storage);
    const candidates: DiagnosticsSessionData[] = [];
    if (active) {
        if (digest && digest.id === active.id) mergeDigestIntoSession(active, digest);
        candidates.push(active);
    } else if (digest) {
        candidates.push(digest);
    }
    if (digest && active && digest.id !== active.id && !digest.ended && sessionIsNewer(digest, active)) {
        candidates.push(digest);
    }
    if (candidates.length === 0) return { previous: previousStored, crashes };

    let latest: DiagnosticsSessionData | undefined;
    let changedCrashes = false;
    for (const candidate of candidates) {
        if (!latest || sessionIsNewer(candidate, latest)) latest = candidate;
        if (!candidate.ended) {
            candidate.recovery = buildRecovery(storage, candidate, now);
            crashes = [candidate, ...crashes.filter((session) => session.id !== candidate.id)].slice(
                0,
                maxCrashes,
            );
            changedCrashes = true;
        }
    }
    if (changedCrashes) {
        crashes = writeStoredCrashes(storage, crashes, maxCrashes);
    }
    if (latest) writeText(storage, DIAG_KEYS.previous, JSON.stringify(latest));
    return { previous: latest ?? previousStored, crashes };
}
