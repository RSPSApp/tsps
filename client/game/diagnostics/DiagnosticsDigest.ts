import type { DiagnosticsExport, DiagnosticsSessionData, DiagEvent } from "./DiagnosticsTypes";

/** Pretty-printed crash digest target: small enough to paste into chat. */
export const MAX_DIGEST_CHARS = 60_000;
/** Compact digest kept in its own localStorage key every heartbeat. */
export const MAX_STORED_DIGEST_CHARS = 28_000;
const MAX_DIGEST_EVENTS = 60;
const MAX_DIGEST_SAMPLES = 15;
const MAX_DIGEST_PHASES = 60;
const MAX_DIGEST_CRUMBS = 60;

function copyEvents(events: readonly DiagEvent[], limit: number): DiagEvent[] {
    return events.slice(-limit).map((event) => ({
        ...event,
        m: event.m && event.m.length > 500 ? `${event.m.slice(0, 499)}…` : event.m,
    }));
}

function measurePretty(session: DiagnosticsSessionData): number {
    return JSON.stringify(session, null, 2).length;
}

/**
 * Builds the compact crash-handoff subset: summary, recovery, environment, phases, crumbs,
 * the last events and last render samples, capped so the pretty JSON stays under the target.
 */
export function buildSessionDigest(
    session: DiagnosticsSessionData,
    maxChars: number = MAX_DIGEST_CHARS,
): DiagnosticsSessionData {
    const events = copyEvents(session.events, MAX_DIGEST_EVENTS);
    const samples = session.samples.slice(-MAX_DIGEST_SAMPLES);
    const phases = session.phases.slice(-MAX_DIGEST_PHASES);
    const crumbs = session.crumbs ? copyEvents(session.crumbs, MAX_DIGEST_CRUMBS) : undefined;
    const digest: DiagnosticsSessionData = {
        ...session,
        env: { ...session.env },
        heartbeat: { ...session.heartbeat },
        summary: { ...session.summary },
        events,
        samples,
        phases,
        ...(crumbs ? { crumbs } : {}),
    };
    let prettyLength = measurePretty(digest);
    while (prettyLength > maxChars) {
        if (events.length > 5) {
            events.splice(0, Math.max(1, Math.ceil(events.length / 4)));
        } else if (samples.length > 2) {
            samples.splice(0, Math.max(1, Math.ceil(samples.length / 2)));
        } else if (phases.length > 5) {
            phases.splice(0, Math.max(1, Math.ceil(phases.length / 4)));
        } else if (crumbs && crumbs.length > 5) {
            crumbs.splice(0, Math.max(1, Math.ceil(crumbs.length / 4)));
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
        prettyLength = measurePretty(digest);
    }
    return digest;
}

export function serializeDigestForStorage(session: DiagnosticsSessionData): string {
    return JSON.stringify(buildSessionDigest(session, MAX_STORED_DIGEST_CHARS));
}

export function findDigestSession(
    current: DiagnosticsSessionData,
    previous: DiagnosticsSessionData | undefined,
    crashes: readonly DiagnosticsSessionData[],
    sessionId?: string,
): DiagnosticsSessionData | undefined {
    if (sessionId) {
        if (current.id === sessionId) return current;
        if (previous?.id === sessionId) return previous;
        return crashes.find((crash) => crash.id === sessionId);
    }
    const foregroundCrash = crashes.find(
        (crash) => crash.recovery?.classification !== "background-eviction",
    );
    if (foregroundCrash) return foregroundCrash;
    const foregroundPrevious =
        previous && previous.recovery?.classification !== "background-eviction" ? previous : undefined;
    return foregroundPrevious ?? current;
}

export function digestSessionJson(
    current: DiagnosticsSessionData,
    previous: DiagnosticsSessionData | undefined,
    crashes: readonly DiagnosticsSessionData[],
    sessionId?: string,
    pretty = true,
): string {
    const selected = findDigestSession(current, previous, crashes, sessionId);
    if (!selected) return "";
    const digest = buildSessionDigest(selected, MAX_DIGEST_CHARS);
    return pretty ? JSON.stringify(digest, null, 2) : JSON.stringify(digest);
}

export function buildExport(
    now: number,
    current: DiagnosticsSessionData,
    previous: DiagnosticsSessionData | undefined,
    crashes: readonly DiagnosticsSessionData[],
): DiagnosticsExport {
    return {
        exportedAt: new Date(now).toISOString(),
        current,
        previous,
        crashes: [...crashes],
    };
}

export function exportSessionJson(
    now: number,
    current: DiagnosticsSessionData,
    previous: DiagnosticsSessionData | undefined,
    crashes: readonly DiagnosticsSessionData[],
    pretty = true,
): string {
    return JSON.stringify(buildExport(now, current, previous, crashes), null, pretty ? 2 : 0);
}

export function digestSessionData(
    current: DiagnosticsSessionData,
    previous: DiagnosticsSessionData | undefined,
    crashes: readonly DiagnosticsSessionData[],
    sessionId?: string,
): DiagnosticsSessionData | undefined {
    const selected = findDigestSession(current, previous, crashes, sessionId);
    return selected ? buildSessionDigest(selected, MAX_DIGEST_CHARS) : undefined;
}
