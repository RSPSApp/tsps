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
    geoBytes?: number;
    texLoaded?: number;
    texTotal?: number;
    canvasBytes?: number;
    sceneBytes?: number;
    cacheMb?: number;
    cacheSparseMb?: number;
    cacheFilesMb?: number;
    imgCount?: number;
    imgMb?: number;
    imgDecBytes?: number;
    gpuTexBytes?: number;
    gpuFbBytes?: number;
    gpuBufBytes?: number;
    uiLayers?: number;
    uiBytes?: number;
    audioBytes?: number;
    wasmBytes?: number;
    js5InFlight?: number;
    js5Queued?: number;
    js5FetchedBytes?: number;
    js5FetchedGroups?: number;
    prefetchActive?: boolean;
    prefetchRemainingBytes?: number;
};

export type DiagnosticsHeartbeat = {
    /** Wall-clock time (Date.now) of the last heartbeat. */
    at: number;
    elapsed: number;
    fps?: number;
    heapMB?: number;
    state?: string;
    frameCount?: number;
    geoMB?: number;
    texLoaded?: number;
    texTotal?: number;
    texMB?: number;
    fbMB?: number;
    bufMB?: number;
    canvasMB?: number;
    sceneMB?: number;
    maps?: number;
    loadedMaps?: number;
    cacheMB?: number;
    cacheSparseMB?: number;
    cacheFilesMB?: number;
    imgCount?: number;
    imgMB?: number;
    imgDecMB?: number;
    uiMB?: number;
    audioMB?: number;
    wasmMB?: number;
    hidden?: boolean;
    visibilityState?: string;
    hiddenSince?: number;
    lastVisibleAt?: number;
    js5InFlight?: number;
    js5FetchedBytes?: number;
    js5FetchedGroups?: number;
    prefetchActive?: boolean;
    prefetchRemainingBytes?: number;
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
    maxGeoMB?: number;
    maxTexLoaded?: number;
    maxTexTotal?: number;
    maxCanvasMB?: number;
    maxSceneMB?: number;
    maxMaps?: number;
    maxLoadedMaps?: number;
    maxCacheMB?: number;
    maxCacheSparseMB?: number;
    maxCacheFilesMB?: number;
    maxImgCount?: number;
    maxImgMB?: number;
    maxImgDecMB?: number;
    maxHeapMB?: number;
    maxGpuTexMB?: number;
    maxGpuFbMB?: number;
    maxGpuBufMB?: number;
    maxUiLayers?: number;
    maxUiMB?: number;
    maxAudioMB?: number;
    maxWasmMB?: number;
};

export type DiagnosticsRecovery = {
    detectedAt: number;
    reason: "unclean-shutdown";
    classification?: "foreground-unclean" | "background-eviction" | "unknown";
    hiddenAtLastHeartbeat?: boolean;
    hiddenMs?: number;
    lastVisibleAt?: number;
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
    /** Small ring of important actions/milestones that console spam cannot evict. */
    crumbs?: DiagEvent[];
    lastVisibleAt?: number;
    hiddenSince?: number;
    hiddenMs?: number;
};

export type DiagnosticResourceSnapshot = {
    cacheBytes?: number;
    cacheSparseAllocatedBytes?: number;
    cacheFileBytes?: number;
    imgCount?: number;
    imgBytes?: number;
    imgDecBytes?: number;
    uiLayers?: number;
    uiBytes?: number;
    audioBytes?: number;
    wasmBytes?: number;
    gpuTexBytes?: number;
    gpuFbBytes?: number;
    gpuBufBytes?: number;
    gpuStale?: boolean;
    js5InFlight?: number;
    js5Queued?: number;
    js5FetchedBytes?: number;
    js5FetchedGroups?: number;
    prefetchActive?: boolean;
    prefetchRemainingBytes?: number;
    prefetchFetchedBytes?: number;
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

export type DiagnosticsStoreOptions = {
    storage?: DiagnosticsStorage | null;
    now?: () => number;
    monotonic?: () => number;
    env?: () => Record<string, unknown>;
    maxEvents?: number;
    maxSamples?: number;
    maxPhases?: number;
    maxPersistChars?: number;
    maxCrumbs?: number;
    hangThresholdMs?: number;
    randomId?: () => string;
};

export const DIAG_VERSION = 1 as const;
export const DIAG_KEY_PREFIX = "osrs.mobilediag.v1";
export const MAX_RETAINED_CRASHES = 5;
export const MAX_CRUMBS = 60;
export const DIAG_KEYS = {
    active: `${DIAG_KEY_PREFIX}.active`,
    heartbeat: `${DIAG_KEY_PREFIX}.heartbeat`,
    previous: `${DIAG_KEY_PREFIX}.previous`,
    crashes: `${DIAG_KEY_PREFIX}.crashes`,
    /** Compact digest of the live session, updated every heartbeat/milestone. */
    lastDigest: `${DIAG_KEY_PREFIX}.lastDigest`,
    /** Legacy single-crash key, still read once when migrating old stored data. */
    lastCrash: `${DIAG_KEY_PREFIX}.lastCrash`,
} as const;
