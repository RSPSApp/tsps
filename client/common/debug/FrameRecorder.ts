import type { RenderStats } from "../../game/render/RenderStats";

// Fixed numeric fields only. Never serialize game objects, URLs, input or chat.
const fields = [
    "ticks", "tickMs", "intervalMs", "budgetMs", "callbackMs", "skipped", "refreshHz", "held",
    "x", "y", "plane", "cameraX", "cameraY", "cameraZ", "pitch", "yaw", "zoom",
    "players", "npcs", "visibleMaps", "loadedMaps", "pendingMaps", "mapsApplied",
    "width", "height", "sceneWidth", "sceneHeight", "distance", "hd", "msaa",
    "batches", "triangles", "textures", "minimapMs", "uploadMs", "uploadBytes", "geometryBytes", "gpuSampleMs",
    "uiRedraw", "uiFullReasons", "uiRects", "uiPixels", "uiTrees",
    "uiCheckMs", "uiTreeMs", "uiOverlayMs", "uiCopyMs", "uiInputMs",
    "tooltipRuns", "tooltipMs", "hoverPickMs", "overlayEntriesMs", "highlightMs",
] as const;
/** Values of `uiRedraw`: how much of the interface canvas a frame drew again. */
export const UI_REDRAW = { none: 0, menu: 1, partial: 2, full: 3 } as const;
/**
 * Why a frame redrew the whole interface: the bits of `uiFullReasons`. Plain numbers, because the
 * overlay decides with them on every frame, recorder or not. Keep them in order, without gaps:
 * the names are exported with the file by position.
 */
export const UI_FULL = {
    firstFrame: 1 << 0,
    rootsChanged: 1 << 1,
    menuToggled: 1 << 2,
    menuOverTradeAmount: 1 << 3,
    tradeAmount: 1 << 4,
    gameFrame: 1 << 5,
    overlaySet: 1 << 6,
    overlayWithoutRects: 1 << 7,
    overlayFonts: 1 << 8,
    sceneClip: 1 << 9,
    noRects: 1 << 10,
} as const;
type Field = typeof fields[number];
type TimedField = Extract<Field, `${string}Ms`>;
const columns = new Map(fields.map((key, index) => [key, index]));
const phaseLimit = 40;
const stride = fields.length + phaseLimit * 2;
const windowMs = 30_000;
/**
 * The session timeline: one sample every few seconds for the whole visit, so a recording shows
 * whether memory-heavy state kept growing while the player explored. Taken from the frame that
 * ends the period; `heapMB` only where the browser reports it (not Safari).
 */
const sessionFields = ["loadedMaps", "textures", "geometryBytes", "players", "npcs", "x", "y", "heapMB"] as const;
const sessionStride = sessionFields.length + 1;
const sessionEveryMs = 5_000;
const sessionCapacity = 720;
/** Changes when a saved state from another build could not be read back: the crash copy checks it. */
export const RECORDER_LAYOUT = [stride, ...fields, ...sessionFields].join();

/** The recorder's numbers in time order, cheap to copy and to store in IndexedDB. */
export interface RecorderState {
    rows: Float32Array;
    starts: Float64Array;
    durations: Float32Array;
    session: Float64Array;
    phases: [string, number][];
    backend: string;
    preset: string;
}

export class FrameRecorder {
    private readonly rows: Float32Array;
    private readonly starts: Float64Array;
    private readonly durations: Float32Array;
    private readonly phases = new Map<string, number>();
    private next = 0;
    private count = 0;
    private current = -1;
    private phase = -1;
    private deadline = 0;
    private backend = "";
    private preset = "";
    private skipInterval = true;
    private lastActorSample = -Infinity;
    private npcs = 0;
    /** Fields being timed, innermost last, and since when the innermost has been running. */
    private readonly timed: TimedField[] = [];
    private timedSince = 0;
    auto = false;
    /** While a recording is being prepared, its own stutter is left out of the intervals. */
    saving = false;
    incident?: () => Trace;
    private ticks = 0;
    private tickMs = 0;
    private readonly session = new Float64Array(sessionCapacity * sessionStride);
    private sessionNext = 0;
    private sessionCount = 0;
    private lastSessionSample = -Infinity;
    /** The recording kept from a visit that ended without the page closing, until `discard` drops it, stored copy included. */
    crashed?: { savedAt: number; hidden: boolean; trace: () => Trace; discard: () => Promise<void> };

    // Simulation runs on its own timer, between animation callbacks.
    noteTicks(count: number, ms: number) {
        this.ticks += count;
        this.tickMs += ms;
    }
    get triggered() { return this.deadline > 0; }

    constructor(private readonly capacity = 3600) {
        this.rows = new Float32Array(capacity * stride);
        this.starts = new Float64Array(capacity);
        this.durations = new Float32Array(capacity);
    }

    interrupt() {
        this.skipInterval = true;
        this.current = this.phase = -1;
    }

    begin(backend: string, preset: string, stats: RenderStats, now = performance.now()) {
        if (backend !== this.backend || preset !== this.preset) {
            this.count = this.next = this.deadline = 0;
            this.backend = backend;
            this.preset = preset;
            this.phases.clear();
            this.interrupt();
        }
        this.current = this.next * stride;
        this.rows.fill(NaN, this.current, this.current + stride);
        this.starts[this.next] = now;
        this.phase = -1;
        this.timed.length = 0;
        if (!this.skipInterval && !this.saving) {
            this.set("ticks", this.ticks);
            this.set("tickMs", this.tickMs);
            this.set("intervalMs", stats.frameTime);
            this.set("callbackMs", stats.callbackDeltaMs);
        }
        this.ticks = this.tickMs = 0;
        this.skipInterval = false;
        this.set("budgetMs", stats.frameBudgetMs);
        this.set("skipped", stats.limiterSkippedCallbacks);
        this.set("refreshHz", stats.estimatedRefreshHz);
    }

    set(key: Field, value: number) {
        if (this.current >= 0) this.rows[this.current + columns.get(key)!] = value;
    }

    add(key: Field, amount: number) {
        if (this.current < 0) return;
        const pos = this.current + columns.get(key)!;
        this.rows[pos] = (this.rows[pos] || 0) + amount;
    }

    /**
     * Times work inside a stage until the matching pop(), as the field's own time: work timed
     * inside it counts for the inner field only, so fields can be added up.
     */
    push(key: TimedField, now = performance.now()) {
        const outer = this.timed[this.timed.length - 1];
        if (outer) this.add(outer, now - this.timedSince);
        this.timed.push(key);
        this.timedSince = now;
    }

    pop(now = performance.now()) {
        const key = this.timed.pop();
        if (key) this.add(key, now - this.timedSince);
        this.timedSince = now;
    }

    sampleNpcs(ecs: {getActiveCount(): number}) {
        // NPC count scans the pool. Sample it at most four times a second.
        if (this.starts[this.next] - this.lastActorSample >= 250) {
            this.npcs = ecs.getActiveCount();
            this.lastActorSample = this.starts[this.next];
        }
        this.set("npcs", this.npcs);
    }

    // One contiguous span per named stage, measured on the main thread.
    mark(name?: string, now = performance.now()) {
        if (this.current < 0) return;
        const offset = now - this.starts[this.next];
        if (this.phase >= 0) this.rows[this.phase + 1] = offset;
        this.phase = -1;
        if (!name) return;
        let id = this.phases.get(name);
        if (id === undefined) {
            if (this.phases.size >= phaseLimit) return;
            this.phases.set(name, id = this.phases.size);
        }
        this.phase = this.current + fields.length + id * 2;
        this.rows[this.phase] = offset;
    }

    end(now = performance.now()) {
        if (this.current < 0) return;
        this.mark(undefined, now);
        const interval = this.rows[this.current + columns.get("intervalMs")!];
        const budget = this.rows[this.current + columns.get("budgetMs")!];
        this.durations[this.next] = now - this.starts[this.next];
        if (now - this.lastSessionSample >= sessionEveryMs) this.sampleSession(now);
        this.current = -1;
        this.next = (this.next + 1) % this.capacity;
        this.count = Math.min(this.capacity, this.count + 1);
        if (!this.auto || this.incident) {
            this.deadline = 0;
        } else if (this.deadline && now >= this.deadline) {
            // Freeze the numeric buffer. Expand into trace objects only on a save tap.
            const copy = FrameRecorder.from(this.export(now));
            this.incident = () => copy.snapshot(now);
            this.deadline = 0;
        } else if (!this.deadline && interval >= Math.max(75, 2 * budget)) {
            this.deadline = now + 3000;
        }
    }

    private sampleSession(now: number) {
        const at = this.sessionNext * sessionStride;
        this.session[at] = now;
        sessionFields.forEach((key, i) => {
            this.session[at + 1 + i] = key === "heapMB" ? heapMB() : this.rows[this.current + columns.get(key)!];
        });
        this.sessionNext = (this.sessionNext + 1) % sessionCapacity;
        this.sessionCount = Math.min(sessionCapacity, this.sessionCount + 1);
        this.lastSessionSample = now;
    }

    /** The frames of the last `ms` (at most `limit`) and the whole session timeline, oldest first. */
    export(now = performance.now(), ms = windowMs, limit = this.capacity): RecorderState {
        let n = 0;
        while (n < Math.min(this.count, limit) && now - this.starts[(this.next + this.capacity - n - 1) % this.capacity] <= ms) n++;
        const rows = new Float32Array(n * stride), starts = new Float64Array(n), durations = new Float32Array(n);
        for (let i = 0; i < n; i++) {
            const index = (this.next + this.capacity - n + i) % this.capacity;
            rows.set(this.rows.subarray(index * stride, (index + 1) * stride), i * stride);
            starts[i] = this.starts[index];
            durations[i] = this.durations[index];
        }
        const session = new Float64Array(this.sessionCount * sessionStride);
        for (let i = 0; i < this.sessionCount; i++) {
            const index = (this.sessionNext + sessionCapacity - this.sessionCount + i) % sessionCapacity;
            session.set(this.session.subarray(index * sessionStride, (index + 1) * sessionStride), i * sessionStride);
        }
        return { rows, starts, durations, session, phases: [...this.phases], backend: this.backend, preset: this.preset };
    }

    static from(state: RecorderState) {
        const copy = new FrameRecorder(Math.max(1, state.starts.length));
        copy.rows.set(state.rows);
        copy.starts.set(state.starts);
        copy.durations.set(state.durations);
        copy.count = state.starts.length;
        copy.backend = state.backend;
        copy.preset = state.preset;
        for (const [key, id] of state.phases) copy.phases.set(key, id);
        copy.session.set(state.session.subarray(0, sessionCapacity * sessionStride));
        copy.sessionCount = Math.min(sessionCapacity, state.session.length / sessionStride);
        copy.sessionNext = copy.sessionCount % sessionCapacity;
        return copy;
    }

    recent(now = performance.now()) {
        const samples: number[] = [];
        for (let i = 1; i <= this.count && samples.length < 60; i++) {
            const index = (this.next + this.capacity - i) % this.capacity;
            if (now - this.starts[index] > 2000) break;
            const ms = this.rows[index * stride + columns.get("intervalMs")!];
            if (ms > 0) samples.push(ms);
        }
        return samples.reverse();
    }

    snapshot(now = performance.now(), crash?: { savedAt: number; hidden: boolean }) {
        const events: TraceEvent[] = [];
        let origin = -1;
        const sessionStart = this.sessionCount ? this.session[((this.sessionNext + sessionCapacity - this.sessionCount) % sessionCapacity) * sessionStride] : -1;
        for (let i = this.count; i > 0; i--) {
            const index = (this.next + this.capacity - i) % this.capacity;
            const start = this.starts[index];
            if (start < now - windowMs) continue;
            if (origin < 0) origin = sessionStart >= 0 ? Math.min(sessionStart, start) : start;
            const ts = Math.round((start - origin) * 1000);
            const base = index * stride;
            const args: Record<string, number> = {};
            fields.forEach((key, j) => {
                const value = this.rows[base + j];
                if (Number.isFinite(value)) args[key] = Math.round(value * 1000) / 1000;
            });
            events.push(event("Frame", ts, Math.round(this.durations[index] * 1000), args));
            for (const [name, id] of this.phases) {
                const pos = base + fields.length + id * 2;
                const from = Math.round(this.rows[pos] * 1000);
                const to = Math.round(this.rows[pos + 1] * 1000);
                if (to > from) events.push(event(name, ts + from, to - from));
            }
        }
        const counters: TraceEvent[] = [];
        if (origin >= 0) {
            // Counter events, first: Perfetto draws each as a track over the whole visit.
            for (let i = 0; i < this.sessionCount; i++) {
                const at = ((this.sessionNext + sessionCapacity - this.sessionCount + i) % sessionCapacity) * sessionStride;
                const args: Record<string, number> = {};
                sessionFields.forEach((key, j) => {
                    const value = this.session[at + 1 + j];
                    if (Number.isFinite(value)) args[key] = Math.round(value * 1000) / 1000;
                });
                counters.push({ name: "Session", ts: Math.round((this.session[at] - origin) * 1000), args, ph: "C", pid: 1, tid: 1, cat: "tsps" });
            }
        }
        return { traceEvents: [...counters, ...events], tsps: { version: 1, renderer: this.backend, preset: this.preset, uiFullReasons: Object.keys(UI_FULL),
            build: process.env.REACT_APP_PROFILE_BUILD || process.env.REACT_APP_VERSION || "unknown",
            ...crash && { crashed: { savedAt: new Date(crash.savedAt).toISOString(), hidden: crash.hidden } } } };
    }
}

function event(name: string, ts: number, dur: number, args?: Record<string, number>) {
    return { name, ts, dur, args, ph: "X", pid: 1, tid: 1, cat: "tsps" } as TraceEvent;
}
interface TraceEvent { name: string; ts: number; dur?: number; args?: Record<string, number>; ph: "X" | "C"; pid: number; tid: number; cat: string }

function heapMB() {
    const memory = (performance as { memory?: { usedJSHeapSize: number } }).memory;
    return memory ? memory.usedJSHeapSize / 1048576 : NaN;
}
export type Trace = ReturnType<FrameRecorder["snapshot"]>;

export const recorder = typeof window !== "undefined" && new URLSearchParams(window.location?.search).has("profile")
    ? new FrameRecorder() : undefined;
if (recorder) {
    document.addEventListener("visibilitychange", () => recorder.interrupt());
    // Kept out of the main bundle, and loaded after the recorder so it can import the class.
    void import("./RecorderPersistence").then(m => m.startCrashRecovery(recorder));
}
