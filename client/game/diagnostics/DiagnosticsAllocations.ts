import type { DiagnosticsStore } from "./DiagnosticsStore";
import type { DiagLevel, RenderSample } from "./DiagnosticsTypes";

export type AllocationEmission = {
    kind: string;
    message: string;
    data: Record<string, unknown>;
    level: DiagLevel;
};

export type AllocationOptions = {
    immediate?: boolean;
    immediateBytes?: number;
    immediateTotal?: number;
    coalesceKey?: string;
    level?: DiagLevel;
};

type PendingAllocation = {
    kind: string;
    bytes: number;
    count: number;
    message: string;
    data: Record<string, unknown>;
    level: DiagLevel;
};

/** Coalesces small allocation deltas into one named event within a heartbeat window. */
export class AllocationBatcher {
    private readonly pending = new Map<string, PendingAllocation>();

    note(
        kind: string,
        deltaBytes: number,
        message: string,
        data: Record<string, unknown> = {},
        options: AllocationOptions = {},
    ): AllocationEmission[] {
        const key = options.coalesceKey ?? kind;
        const absolute = Math.abs(deltaBytes);
        const existing = this.pending.get(key);
        const pendingAbs = existing ? Math.abs(existing.bytes) : 0;
        const immediate =
            options.immediate === true ||
            (options.immediateBytes !== undefined && absolute >= options.immediateBytes) ||
            (options.immediateTotal !== undefined && pendingAbs + absolute >= options.immediateTotal);
        if (immediate) {
            const emitted: AllocationEmission[] = [];
            if (existing) {
                emitted.push(this.emissionOf(existing));
                this.pending.delete(key);
            }
            emitted.push({
                kind,
                message,
                data: { ...data, bytes: deltaBytes },
                level: options.level ?? "info",
            });
            return emitted;
        }
        if (existing) {
            existing.bytes += deltaBytes;
            existing.count++;
            existing.message = message;
            existing.data = { ...existing.data, ...data };
        } else {
            this.pending.set(key, {
                kind,
                bytes: deltaBytes,
                count: 1,
                message,
                data: { ...data },
                level: options.level ?? "info",
            });
        }
        return [];
    }

    drain(): AllocationEmission[] {
        if (this.pending.size === 0) return [];
        const emitted: AllocationEmission[] = [];
        for (const pending of this.pending.values()) emitted.push(this.emissionOf(pending));
        this.pending.clear();
        return emitted;
    }

    private emissionOf(pending: PendingAllocation): AllocationEmission {
        const message =
            pending.count > 1 ? `${pending.message} (x${pending.count})` : pending.message;
        return {
            kind: pending.kind,
            message,
            data: {
                ...pending.data,
                bytes: pending.bytes,
                coalesced: pending.count > 1 ? pending.count : undefined,
            },
            level: pending.level,
        };
    }
}

const MB = 1_048_576;

function toMb(bytes: number | undefined): number | undefined {
    return bytes === undefined ? undefined : Math.round((bytes / MB) * 100) / 100;
}

/** Emits named allocation crumbs from once-per-second resource samples. */
export class SampleAllocationTracker {
    private seen = false;
    private lastCacheMb = 0;
    private lastCacheT = 0;
    private lastImageCount?: number;
    private lastImageDecBytes?: number;
    private lastUiBytes?: number;
    private lastAudioBytes?: number;
    private lastWasmBytes?: number;
    private lastTexBytes?: number;
    private lastFbBytes?: number;
    private lastCanvas?: { w: number; h: number; sw: number; sh: number };

    constructor(private readonly store: DiagnosticsStore) {}

    observe(sample: RenderSample): void {
        const cacheMb = sample.cacheMb;
        const cacheSparseMb = sample.cacheSparseMb;
        const cacheFilesMb = sample.cacheFilesMb;
        if (!this.seen) {
            this.seen = true;
            this.lastCacheMb = cacheMb ?? 0;
            this.lastCacheT = sample.t;
            this.lastImageCount = sample.imgCount;
            this.lastImageDecBytes = sample.imgDecBytes;
            this.lastUiBytes = sample.uiBytes;
            this.lastAudioBytes = sample.audioBytes;
            this.lastWasmBytes = sample.wasmBytes;
            this.lastTexBytes = sample.gpuTexBytes;
            this.lastFbBytes = sample.gpuFbBytes;
            this.lastCanvas =
                sample.w !== undefined && sample.h !== undefined
                    ? { w: sample.w, h: sample.h, sw: sample.sw ?? 0, sh: sample.sh ?? 0 }
                    : undefined;
            return;
        }
        const events: AllocationEmission[] = [];
        if (cacheMb !== undefined) {
            const delta = cacheMb - this.lastCacheMb;
            const elapsed = Math.max(0, sample.t - this.lastCacheT);
            if (delta >= 8 || (delta >= 4 && elapsed >= 1_000)) {
                events.push({
                    kind: "cache-growth",
                    message: `cache ${this.lastCacheMb}->${cacheMb}MB (+${delta.toFixed(1)}MB)`,
                    data: {
                        cacheMB: cacheMb,
                        deltaMB: Math.round(delta * 100) / 100,
                        cacheSparseMB: cacheSparseMb,
                        cacheFilesMB: cacheFilesMb,
                        js5InFlight: sample.js5InFlight,
                        js5FetchedBytes: sample.js5FetchedBytes,
                        js5FetchedGroups: sample.js5FetchedGroups,
                        prefetchActive: sample.prefetchActive,
                        prefetchRemainingBytes: sample.prefetchRemainingBytes,
                    },
                    level: "info",
                });
                this.lastCacheMb = cacheMb;
                this.lastCacheT = sample.t;
            }
        }
        if (sample.gpuTexBytes !== undefined) {
            const delta = sample.gpuTexBytes - (this.lastTexBytes ?? sample.gpuTexBytes);
            if (Math.abs(delta) >= MB) {
                events.push({
                    kind: "tex-upload",
                    message: `GPU textures ${delta >= 0 ? "+" : ""}${(delta / MB).toFixed(1)}MB`,
                    data: {
                        deltaBytes: delta,
                        gpuTexMB: toMb(sample.gpuTexBytes),
                        texLoaded: sample.texLoaded,
                        texTotal: sample.texTotal,
                    },
                    level: "info",
                });
            }
            this.lastTexBytes = sample.gpuTexBytes;
        }
        if (sample.gpuFbBytes !== undefined) {
            const delta = sample.gpuFbBytes - (this.lastFbBytes ?? sample.gpuFbBytes);
            if (Math.abs(delta) >= MB) {
                events.push({
                    kind: "fb-resize",
                    message: `framebuffers ${delta >= 0 ? "+" : ""}${(delta / MB).toFixed(1)}MB`,
                    data: { deltaBytes: delta, gpuFbMB: toMb(sample.gpuFbBytes) },
                    level: "info",
                });
            }
            this.lastFbBytes = sample.gpuFbBytes;
        }
        if (sample.w !== undefined && sample.h !== undefined && this.lastCanvas) {
            const next = { w: sample.w, h: sample.h, sw: sample.sw ?? 0, sh: sample.sh ?? 0 };
            const prev = this.lastCanvas;
            if (prev.w !== next.w || prev.h !== next.h || prev.sw !== next.sw || prev.sh !== next.sh) {
                events.push({
                    kind: "fb-resize",
                    message: `canvas ${prev.w}x${prev.h}/${prev.sw}x${prev.sh} -> ${next.w}x${next.h}/${next.sw}x${next.sh}`,
                    data: { old: prev, next, gpuFbMB: toMb(sample.gpuFbBytes) },
                    level: "info",
                });
                this.lastCanvas = next;
            }
        } else if (sample.w !== undefined && sample.h !== undefined) {
            this.lastCanvas = { w: sample.w, h: sample.h, sw: sample.sw ?? 0, sh: sample.sh ?? 0 };
        }
        if (sample.imgCount !== undefined && sample.imgDecBytes !== undefined) {
            const countDelta =
                this.lastImageCount === undefined ? 0 : sample.imgCount - this.lastImageCount;
            const byteDelta =
                this.lastImageDecBytes === undefined
                    ? 0
                    : sample.imgDecBytes - this.lastImageDecBytes;
            if (countDelta >= 5 || byteDelta >= MB) {
                events.push({
                    kind: "image-burst",
                    message: `images +${countDelta} (+${(byteDelta / MB).toFixed(1)}MB decoded)`,
                    data: {
                        count: countDelta,
                        imgCount: sample.imgCount,
                        deltaBytes: byteDelta,
                        imgDecMB: toMb(sample.imgDecBytes),
                    },
                    level: "info",
                });
            }
            this.lastImageCount = sample.imgCount;
            this.lastImageDecBytes = sample.imgDecBytes;
        }
        if (sample.uiBytes !== undefined) {
            const delta = sample.uiBytes - (this.lastUiBytes ?? sample.uiBytes);
            if (delta >= 4 * MB) {
                events.push({
                    kind: "ui-layer-alloc",
                    message: `UI layers +${(delta / MB).toFixed(1)}MB`,
                    data: { deltaBytes: delta, uiMB: toMb(sample.uiBytes), uiLayers: sample.uiLayers },
                    level: "info",
                });
            }
            this.lastUiBytes = sample.uiBytes;
        }
        if (sample.audioBytes !== undefined) {
            const delta = sample.audioBytes - (this.lastAudioBytes ?? sample.audioBytes);
            if (delta >= 4 * MB) {
                events.push({
                    kind: "audio-decode",
                    message: `audio +${(delta / MB).toFixed(1)}MB`,
                    data: { deltaBytes: delta, audioMB: toMb(sample.audioBytes) },
                    level: "info",
                });
            }
            this.lastAudioBytes = sample.audioBytes;
        }
        if (sample.wasmBytes !== undefined) {
            const delta = sample.wasmBytes - (this.lastWasmBytes ?? sample.wasmBytes);
            if (delta >= 4 * MB) {
                events.push({
                    kind: "wasm-grow",
                    message: `WASM +${(delta / MB).toFixed(1)}MB`,
                    data: { deltaBytes: delta, wasmMB: toMb(sample.wasmBytes) },
                    level: "info",
                });
            }
            this.lastWasmBytes = sample.wasmBytes;
        }
        if (events.length > 0) {
            for (const event of events) {
                this.store.mark(event.kind, event.message, event.data, event.level);
            }
            this.store.flush();
        }
    }
}

/** Wires allocation batching and sample-derived events into one store. */
export class StoreAllocationCoordinator {
    private readonly batcher = new AllocationBatcher();
    private readonly samples: SampleAllocationTracker;

    constructor(private readonly store: DiagnosticsStore) {
        this.samples = new SampleAllocationTracker(store);
    }

    note(
        kind: string,
        deltaBytes: number,
        message: string,
        data: Record<string, unknown> = {},
        options: AllocationOptions = {},
    ): void {
        const emissions = this.batcher.note(kind, deltaBytes, message, data, options);
        if (emissions.length === 0) return;
        this.emit(emissions);
        this.store.flush();
    }

    observe(sample: RenderSample): void {
        this.samples.observe(sample);
    }

    flushPending(): void {
        const emissions = this.batcher.drain();
        if (emissions.length > 0) this.emit(emissions);
    }

    private emit(emissions: readonly AllocationEmission[]): void {
        for (const emission of emissions) {
            this.store.mark(emission.kind, emission.message, emission.data, emission.level);
        }
    }
}
