/** Shared shapes for the persistent mobile/diagnostics recorder. Keep JSON-friendly. */

export type DiagLevel = "debug" | "log" | "info" | "warn" | "error";

export type DiagEvent = {
    /** Milliseconds since the session started (monotonic clock). */
    t: number;
    /** Short kind: phase, console, error, state, renderer, hang, long-task, ... */
    k: string;
    l?: DiagLevel;
    m?: string;
    d?: Record<string, unknown>;
};

export type DiagPhase = {
    /** Phase name, e.g. "cache-load". */
    n: string;
    /** Start offset in milliseconds from session start. */
    t: number;
    /** Duration in milliseconds. */
    ms: number;
    /** Optional short detail (label, bytes, renderer type, ...). */
    d?: string;
};

export type RenderSample = {
    /** Milliseconds since session start. */
    t: number;
    fps: number;
    /** Last frame interval (ms). */
    frame: number;
    /** Last frame's synchronous JS/render time (ms). */
    js: number;
    maxFrame?: number;
    maxJs?: number;
    frames?: number;
    slow25?: number;
    slow50?: number;
    heap?: number;
    maps?: number;
    loadedMaps?: number;
    tris?: number;
    batches?: number;
    w?: number;
    h?: number;
    sw?: number;
    sh?: number;
    hidden?: boolean;
};

export type DiagnosticsHeartbeat = {
    /** Wall-clock time (Date.now) of the last heartbeat. */
    at: number;
    elapsed: number;
    fps?: number;
    heapMB?: number;
    state?: string;
    frameCount?: number;
};

export type DiagnosticsSummary = {
    renderer?: string;
    cache?: string;
    state?: string;
    errors: number;
    warnings: number;
    longTasks: number;
    longTaskMs: number;
    maxLongTaskMs: number;
    hangs: number;
    maxHangMs: number;
    slowFrames: number;
    maxFrameMs: number;
    minFps?: number;
    avgFps?: number;
    contextLost: number;
    renderErrors: number;
    persisted: boolean;
};

export type DiagnosticsRecovery = {
    detectedAt: number;
    reason: "unclean-shutdown";
    lastHeartbeatAt?: number;
    lastElapsedMs?: number;
    silentMs?: number;
};

export type DiagnosticsSessionData = {
    v: 1;
    id: string;
    startedAt: number;
    startedAtIso: string;
    ended: boolean;
    endedAt?: number;
    endReason?: string;
    heartbeat: DiagnosticsHeartbeat;
    env: Record<string, unknown>;
    phases: DiagPhase[];
    events: DiagEvent[];
    samples: RenderSample[];
    summary: DiagnosticsSummary;
    recovery?: DiagnosticsRecovery;
};

export type DiagnosticsExport = {
    exportedAt: string;
    current: DiagnosticsSessionData;
    previous?: DiagnosticsSessionData;
    /** Uncleanly-ended sessions, newest first (up to MAX_RETAINED_CRASHES). */
    crashes: DiagnosticsSessionData[];
};

export type DiagnosticsStorage = {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
    removeItem(key: string): void;
};

export const DIAG_VERSION = 1 as const;
export const DIAG_KEY_PREFIX = "osrs.mobilediag.v1";
export const MAX_RETAINED_CRASHES = 5;
export const DIAG_KEYS = {
    active: `${DIAG_KEY_PREFIX}.active`,
    heartbeat: `${DIAG_KEY_PREFIX}.heartbeat`,
    previous: `${DIAG_KEY_PREFIX}.previous`,
    crashes: `${DIAG_KEY_PREFIX}.crashes`,
    /** Legacy single-crash key, still read once when migrating old stored data. */
    lastCrash: `${DIAG_KEY_PREFIX}.lastCrash`,
} as const;
