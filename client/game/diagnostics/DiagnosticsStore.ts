import {
    adoptPriorSessions,
    removeText,
    serializeSessionForStorage,
    writeText,
} from "./DiagnosticsPersistence";
import {
    DIAG_KEYS,
    DIAG_VERSION,
    type DiagnosticsExport,
    type DiagnosticsHeartbeat,
    type DiagnosticsSessionData,
    type DiagnosticsStorage,
    type DiagnosticsSummary,
    type DiagEvent,
    type DiagLevel,
    type DiagPhase,
    type RenderSample,
} from "./DiagnosticsTypes";

export type DiagnosticsStoreOptions = {
    storage?: DiagnosticsStorage | null;
    now?: () => number;
    monotonic?: () => number;
    env?: () => Record<string, unknown>;
    maxEvents?: number;
    maxSamples?: number;
    maxPhases?: number;
    maxPersistChars?: number;
    hangThresholdMs?: number;
    randomId?: () => string;
};

const DEFAULT_MAX_EVENTS = 1500;
const DEFAULT_MAX_SAMPLES = 360;
const DEFAULT_MAX_PHASES = 120;
const DEFAULT_MAX_CHARS = 400_000;
const DEFAULT_HANG_MS = 2_000;
const MAX_MESSAGE_CHARS = 2_000;

function defaultId(now: number): string {
    const random = Math.random().toString(36).slice(2, 8);
    return `${now.toString(36)}-${random}`;
}

function freshSummary(): DiagnosticsSummary {
    return {
        errors: 0,
        warnings: 0,
        longTasks: 0,
        longTaskMs: 0,
        maxLongTaskMs: 0,
        hangs: 0,
        maxHangMs: 0,
        slowFrames: 0,
        maxFrameMs: 0,
        contextLost: 0,
        renderErrors: 0,
        persisted: false,
    };
}

/**
 * A crash-safe diagnostic session store. It keeps a readable in-memory session, mirrors it to
 * localStorage (active, previous and a ring of crash snapshots), and retains the prior page's
 * data when the page reloads after a crash. Storage failures never throw.
 */
export class DiagnosticsStore {
    private readonly storage: DiagnosticsStorage | null;
    private readonly now: () => number;
    private readonly monotonic: () => number;
    private readonly maxEvents: number;
    private readonly maxSamples: number;
    private readonly maxPhases: number;
    private readonly maxPersistChars: number;
    private readonly hangThresholdMs: number;
    private readonly startPerf: number;
    private readonly listeners = new Set<() => void>();
    private session: DiagnosticsSessionData;
    private previous?: DiagnosticsSessionData;
    /** Uncleanly-ended sessions, newest first. */
    private crashes: DiagnosticsSessionData[] = [];
    private dirty = false;
    private lastTickPerf: number;
    private fpsSum = 0;
    private fpsCount = 0;
    private version = 0;

    constructor(private readonly options: DiagnosticsStoreOptions = {}) {
        this.storage = options.storage ?? null;
        this.now = options.now ?? (() => Date.now());
        this.monotonic = options.monotonic ?? (() => (typeof performance !== "undefined" ? performance.now() : this.now()));
        this.maxEvents = options.maxEvents ?? DEFAULT_MAX_EVENTS;
        this.maxSamples = options.maxSamples ?? DEFAULT_MAX_SAMPLES;
        this.maxPhases = options.maxPhases ?? DEFAULT_MAX_PHASES;
        this.maxPersistChars = options.maxPersistChars ?? DEFAULT_MAX_CHARS;
        this.hangThresholdMs = options.hangThresholdMs ?? DEFAULT_HANG_MS;
        const now = this.now();
        this.startPerf = this.monotonic();
        this.lastTickPerf = this.startPerf;
        const prior = adoptPriorSessions(this.storage, now);
        this.previous = prior.previous;
        this.crashes = prior.crashes;
        this.session = this.newSession(now, options.env?.() ?? {});
        this.flush();
    }

    private newSession(now: number, env: Record<string, unknown>): DiagnosticsSessionData {
        return {
            v: DIAG_VERSION,
            id: (this.options.randomId ?? (() => defaultId(now)))(),
            startedAt: now,
            startedAtIso: new Date(now).toISOString(),
            ended: false,
            heartbeat: { at: now, elapsed: 0 },
            env: { ...env },
            phases: [],
            events: [],
            samples: [],
            summary: freshSummary(),
        };
    }

    elapsed(): number {
        return Math.max(0, this.monotonic() - this.startPerf);
    }

    getSession(): DiagnosticsSessionData {
        return this.session;
    }

    getPrevious(): DiagnosticsSessionData | undefined {
        return this.previous;
    }

    getLastCrash(): DiagnosticsSessionData | undefined {
        return this.crashes[0];
    }

    /** All retained crash sessions, newest first (up to MAX_RETAINED_CRASHES). */
    getCrashes(): readonly DiagnosticsSessionData[] {
        return this.crashes;
    }

    getVersion(): number {
        return this.version;
    }

    subscribe(listener: () => void): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    private notify(): void {
        this.version++;
        for (const listener of [...this.listeners]) {
            try {
                listener();
            } catch {}
        }
    }

    /** Record a small structured event. `t` is milliseconds since this session began. */
    mark(
        kind: string,
        message?: string,
        data?: Record<string, unknown>,
        level?: DiagLevel,
    ): DiagEvent {
        const event: DiagEvent = { t: Math.round(this.elapsed()), k: kind };
        if (level) event.l = level;
        if (message !== undefined) {
            event.m = message.length > MAX_MESSAGE_CHARS ? `${message.slice(0, MAX_MESSAGE_CHARS - 1)}…` : message;
        }
        if (data) event.d = data;
        this.session.events.push(event);
        if (this.session.events.length > this.maxEvents) {
            this.session.events.splice(0, this.session.events.length - this.maxEvents);
        }
        this.applySummary(event);
        this.session.summary.state = this.session.heartbeat.state;
        this.dirty = true;
        this.notify();
        return event;
    }

    private applySummary(event: DiagEvent): void {
        const summary = this.session.summary;
        if (event.l === "warn") summary.warnings++;
        if (event.l === "error") summary.errors++;
        if (event.k === "long-task") {
            const ms = Number(event.d?.ms ?? 0) || 0;
            summary.longTasks++;
            summary.longTaskMs += ms;
            summary.maxLongTaskMs = Math.max(summary.maxLongTaskMs, ms);
        } else if (event.k === "hang") {
            const ms = Number(event.d?.ms ?? 0) || 0;
            summary.hangs++;
            summary.maxHangMs = Math.max(summary.maxHangMs, ms);
        } else if (event.k === "context-lost") {
            summary.contextLost++;
        } else if (event.k === "render-error") {
            summary.renderErrors++;
        }
    }

    /** Starts a timed startup/loading phase; call the returned function when it ends. */
    beginPhase(name: string): (detail?: string) => void {
        const started = this.monotonic();
        let done = false;
        return (detail?: string) => {
            if (done) return;
            done = true;
            const ms = Math.max(0, Math.round(this.monotonic() - started));
            const t = Math.max(0, Math.round(started - this.startPerf));
            const phase: DiagPhase = { n: name, t, ms };
            if (detail) phase.d = detail.length > 500 ? `${detail.slice(0, 499)}…` : detail;
            this.session.phases.push(phase);
            if (this.session.phases.length > this.maxPhases) {
                this.session.phases.splice(0, this.session.phases.length - this.maxPhases);
            }
            this.dirty = true;
            this.notify();
            // Startup phases are the sequence a crash report needs; persist each one promptly.
            this.flush();
        };
    }

    updateEnvironment(patch: Record<string, unknown>): void {
        Object.assign(this.session.env, patch);
        if (typeof patch.renderer === "string") this.session.summary.renderer = patch.renderer;
        if (typeof patch.cache === "string") this.session.summary.cache = patch.cache;
        this.dirty = true;
        this.notify();
    }

    setState(state: string): void {
        this.session.heartbeat.state = state;
        this.session.summary.state = state;
        this.dirty = true;
    }

    recordVital(name: string, value: number, rating?: string, detail?: Record<string, unknown>): void {
        this.mark("vital", `${name}=${Number.isFinite(value) ? value.toFixed(1) : value}${rating ? ` (${rating})` : ""}`, {
            name,
            value,
            rating,
            ...detail,
        });
    }

    noteRenderSample(sample: RenderSample): void {
        this.session.samples.push(sample);
        if (this.session.samples.length > this.maxSamples) {
            this.session.samples.splice(0, this.session.samples.length - this.maxSamples);
        }
        const summary = this.session.summary;
        if (Number.isFinite(sample.fps) && sample.fps > 0) {
            this.fpsSum += sample.fps;
            this.fpsCount++;
            summary.avgFps = Math.round((this.fpsSum / this.fpsCount) * 10) / 10;
            summary.minFps =
                summary.minFps === undefined ? Math.round(sample.fps) : Math.min(summary.minFps, Math.round(sample.fps));
        }
        if (sample.maxFrame !== undefined) {
            summary.maxFrameMs = Math.max(summary.maxFrameMs, Math.round(sample.maxFrame));
        }
        if (sample.slow25 !== undefined) summary.slowFrames += sample.slow25;
        this.session.heartbeat.fps = sample.fps;
        this.session.heartbeat.heapMB = sample.heap;
        this.dirty = true;
        this.notify();
    }

    /** One-second liveness tick. A long gap between ticks is recorded as a hang. */
    heartbeat(extra: Partial<DiagnosticsHeartbeat> = {}): void {
        const perf = this.monotonic();
        const gap = perf - this.lastTickPerf;
        this.lastTickPerf = perf;
        if (gap > this.hangThresholdMs) {
            this.mark("hang", `main thread stalled ${Math.round(gap)}ms`, {
                ms: Math.round(gap),
                thresholdMs: this.hangThresholdMs,
            }, "warn");
        }
        const now = this.now();
        this.session.heartbeat = {
            ...this.session.heartbeat,
            ...extra,
            at: now,
            elapsed: Math.round(this.elapsed()),
        };
        writeText(
            this.storage,
            DIAG_KEYS.heartbeat,
            JSON.stringify({ id: this.session.id, heartbeat: this.session.heartbeat }),
        );
        // Persist changed events/samples at most once per heartbeat instead of every mark.
        if (this.dirty || gap > this.hangThresholdMs) this.flush();
    }

    /** Persists the full active session now (trimmed to the storage budget). */
    flush(): boolean {
        if (!this.storage) {
            this.session.summary.persisted = false;
            this.dirty = false;
            return false;
        }
        this.session.heartbeat.at = this.now();
        this.session.heartbeat.elapsed = Math.round(this.elapsed());
        // Try the normal budget, then smaller snapshots if the browser quota is tight.
        let ok = this.writeSession(this.session, this.maxPersistChars);
        if (!ok) ok = this.writeSession(this.session, Math.floor(this.maxPersistChars / 2));
        if (!ok) ok = this.writeSession(this.session, 60_000);
        this.session.summary.persisted = ok;
        this.dirty = false;
        return ok;
    }

    private writeSession(session: DiagnosticsSessionData, maxChars: number): boolean {
        const json = serializeSessionForStorage(session, maxChars);
        return writeText(this.storage, DIAG_KEYS.active, json);
    }

    /** Marks the page unloaded cleanly (navigation/reload), retaining the session as previous. */
    end(reason = "pagehide"): void {
        if (this.session.ended) {
            this.flush();
            return;
        }
        this.session.ended = true;
        this.session.endedAt = this.now();
        this.session.endReason = reason;
        this.mark("session-end", `ended (${reason})`);
        this.flush();
        removeText(this.storage, DIAG_KEYS.heartbeat);
    }

    /** Reverses a persisted bfcache end when the same page is shown again. */
    resume(reason = "pageshow"): void {
        if (!this.session.ended) return;
        this.session.ended = false;
        delete this.session.endedAt;
        delete this.session.endReason;
        this.mark("session-resume", reason);
        this.flush();
    }

    get dirtyFlag(): boolean {
        return this.dirty;
    }

    clearSavedSessions(): void {
        this.previous = undefined;
        this.crashes = [];
        removeText(this.storage, DIAG_KEYS.previous);
        removeText(this.storage, DIAG_KEYS.crashes);
        removeText(this.storage, DIAG_KEYS.lastCrash);
        this.notify();
    }

    /** Builds the JSON-ready handoff payload (current + previous + retained crashes). */
    exportData(): DiagnosticsExport {
        return {
            exportedAt: new Date(this.now()).toISOString(),
            current: this.session,
            previous: this.previous,
            crashes: this.crashes,
        };
    }

    exportJson(pretty = true): string {
        return JSON.stringify(this.exportData(), null, pretty ? 2 : 0);
    }
}
