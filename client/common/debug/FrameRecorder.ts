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
/** Why a frame redrew the whole interface: the bits of `uiFullReasons`, lowest first. Exported with the file. */
export const UI_FULL_REASONS = [
    "firstFrame", "rootsChanged", "menuToggled", "menuOverTradeAmount", "tradeAmount", "gameFrame",
    "overlaySet", "overlayWithoutRects", "overlayFonts", "sceneClip", "noRects",
] as const;
export type UiFullReason = typeof UI_FULL_REASONS[number];
/** The bits of `uiFullReasons` for the reasons that hold; 0 when none does. */
export function uiFullReasonBits(reasons: Partial<Record<UiFullReason, boolean>>): number {
    let bits = 0;
    for (let i = 0; i < UI_FULL_REASONS.length; i++) if (reasons[UI_FULL_REASONS[i]]) bits |= 1 << i;
    return bits;
}

type Field = typeof fields[number];
type TimedField = Extract<Field, `${string}Ms`>;
const columns = new Map(fields.map((key, index) => [key, index]));
const phaseLimit = 40;
const stride = fields.length + phaseLimit * 2;
const windowMs = 30_000;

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
        this.current = -1;
        this.next = (this.next + 1) % this.capacity;
        this.count = Math.min(this.capacity, this.count + 1);
        if (!this.auto || this.incident) {
            this.deadline = 0;
        } else if (this.deadline && now >= this.deadline) {
            // Freeze the numeric buffer. Expand into trace objects only on a save tap.
            const copy = new FrameRecorder(this.capacity);
            copy.rows.set(this.rows);
            copy.starts.set(this.starts);
            copy.durations.set(this.durations);
            copy.count = this.count;
            copy.next = this.next;
            copy.backend = this.backend;
            copy.preset = this.preset;
            for (const [key, id] of this.phases) copy.phases.set(key, id);
            this.incident = () => copy.snapshot(now);
            this.deadline = 0;
        } else if (!this.deadline && interval >= Math.max(75, 2 * budget)) {
            this.deadline = now + 3000;
        }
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

    snapshot(now = performance.now()) {
        const events: TraceEvent[] = [];
        let origin = -1;
        for (let i = this.count; i > 0; i--) {
            const index = (this.next + this.capacity - i) % this.capacity;
            const start = this.starts[index];
            if (start < now - windowMs) continue;
            if (origin < 0) origin = start;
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
        return { traceEvents: events, tsps: { version: 1, renderer: this.backend, preset: this.preset, uiFullReasons: UI_FULL_REASONS,
            build: process.env.REACT_APP_PROFILE_BUILD || process.env.REACT_APP_VERSION || "unknown" } };
    }
}

function event(name: string, ts: number, dur: number, args?: Record<string, number>) {
    return { name, ts, dur, args, ph: "X", pid: 1, tid: 1, cat: "tsps" };
}
type TraceEvent = ReturnType<typeof event>;
export type Trace = ReturnType<FrameRecorder["snapshot"]>;

export const recorder = typeof window !== "undefined" && new URLSearchParams(window.location?.search).has("profile")
    ? new FrameRecorder() : undefined;
if (recorder) document.addEventListener("visibilitychange", () => recorder.interrupt());
