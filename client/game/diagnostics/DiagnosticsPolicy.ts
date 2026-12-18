import type { DiagnosticsSummary, DiagEvent, RenderSample } from "./DiagnosticsTypes";

export function freshSummary(): DiagnosticsSummary {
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

export function defaultId(now: number): string {
    const random = Math.random().toString(36).slice(2, 8);
    return `${now.toString(36)}-${random}`;
}

const CRUMB_KINDS = new Set([
    "phase",
    "game-state",
    "login",
    "login-response",
    "handshake-received",
    "renderer-init",
    "renderer-init-error",
    "renderer",
    "renderer-create",
    "renderer-ready",
    "renderer-switch",
    "webgl-init",
    "webgpu-init",
    "scene-ready",
    "first-world-frame",
    "first-map-loaded",
    "map-milestone",
    "maps-changed",
    "widgets-opened",
    "resize",
    "memory-threshold",
    "context-lost",
    "context-restored",
    "gpu-device-lost",
    "visibility",
    "lifecycle",
    "uncaught-error",
    "unhandled-rejection",
    "hang",
    "frame-stall",
    "long-task",
    "recovery",
    "js5-peak",
    "geo-alloc",
    "geo-free",
    "tex-upload",
    "tex-resize",
    "fb-resize",
    "image-burst",
    "cache-growth",
    "ui-layer-alloc",
    "audio-decode",
    "wasm-grow",
    "console-suppressed",
]);

const THRESHOLDS = {
    geoMB: [64, 128, 256, 512],
    canvasMB: [16, 64, 128],
    texLoaded: [250, 500, 1000, 2000],
    heapMB: [128, 256, 512],
    cacheMB: [64, 128, 256],
    gpuTexMB: [64, 128, 256, 512],
    gpuFbMB: [32, 64, 128, 256],
    gpuBufMB: [64, 128, 256, 512],
    imgDecMB: [64, 128, 256, 512],
    uiMB: [64, 128, 256, 512],
    audioMB: [64, 128, 256, 512],
    wasmMB: [16, 32, 64, 128],
} as const;

export type ThresholdMetric = keyof typeof THRESHOLDS;

export type ThresholdCrossing = {
    metric: ThresholdMetric;
    value: number;
    threshold: number;
};

export function bytesToMb(bytes: number): number {
    return Math.round((bytes / 1_048_576) * 100) / 100;
}

function truncateText(text: string | undefined, max: number): string | undefined {
    if (text === undefined) return undefined;
    return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function compactData(data: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
    if (!data) return undefined;
    const compact: Record<string, unknown> = {};
    let kept = 0;
    for (const [key, value] of Object.entries(data)) {
        if (kept >= 10) break;
        if (typeof value === "number" || typeof value === "boolean" || value === null) {
            compact[key] = value;
            kept++;
        } else if (typeof value === "string") {
            compact[key] = value.length > 100 ? `${value.slice(0, 99)}…` : value;
            kept++;
        }
    }
    return kept > 0 ? compact : undefined;
}

export function buildCrumb(event: DiagEvent): DiagEvent | undefined {
    if (!CRUMB_KINDS.has(event.k) && event.l !== "warn" && event.l !== "error") return undefined;
    const crumb: DiagEvent = {
        t: event.t,
        k: event.k.length > 40 ? event.k.slice(0, 40) : event.k,
    };
    if (event.l) crumb.l = event.l;
    if (event.m !== undefined) crumb.m = truncateText(event.m, 220);
    const data = compactData(event.d);
    if (data) crumb.d = data;
    return crumb;
}

export function buildPhaseCrumb(
    t: number,
    name: string,
    ms: number,
    detail?: string,
): DiagEvent {
    const crumb: DiagEvent = {
        t,
        k: "phase",
        m: truncateText(`phase ${name} ${ms}ms${detail ? ` ${detail}` : ""}`, 220),
        d: { name, ms, ...(detail ? { detail: truncateText(detail, 100) } : {}) },
    };
    return crumb;
}

export function collectThresholdCrossings(
    sample: RenderSample,
    fired: Set<string>,
): ThresholdCrossing[] {
    const metrics: Array<[ThresholdMetric, number | undefined]> = [
        ["geoMB", sample.geoBytes !== undefined ? bytesToMb(sample.geoBytes) : undefined],
        ["canvasMB", sample.canvasBytes !== undefined ? bytesToMb(sample.canvasBytes) : undefined],
        ["texLoaded", sample.texLoaded],
        ["heapMB", sample.heap],
        ["cacheMB", sample.cacheMb],
        ["gpuTexMB", sample.gpuTexBytes !== undefined ? bytesToMb(sample.gpuTexBytes) : undefined],
        ["gpuFbMB", sample.gpuFbBytes !== undefined ? bytesToMb(sample.gpuFbBytes) : undefined],
        ["gpuBufMB", sample.gpuBufBytes !== undefined ? bytesToMb(sample.gpuBufBytes) : undefined],
        ["imgDecMB", sample.imgDecBytes !== undefined ? bytesToMb(sample.imgDecBytes) : undefined],
        ["uiMB", sample.uiBytes !== undefined ? bytesToMb(sample.uiBytes) : undefined],
        ["audioMB", sample.audioBytes !== undefined ? bytesToMb(sample.audioBytes) : undefined],
        ["wasmMB", sample.wasmBytes !== undefined ? bytesToMb(sample.wasmBytes) : undefined],
    ];
    const crossings: ThresholdCrossing[] = [];
    for (const [metric, value] of metrics) {
        if (value === undefined || !Number.isFinite(value)) continue;
        for (const threshold of THRESHOLDS[metric]) {
            if (value < threshold) continue;
            const key = `${metric}:${threshold}`;
            if (fired.has(key)) continue;
            fired.add(key);
            crossings.push({ metric, value, threshold });
        }
    }
    return crossings;
}

export function thresholdMessage(crossing: ThresholdCrossing): string {
    const unit = crossing.metric === "texLoaded" ? "" : "MB";
    return `${crossing.metric} ${crossing.value}${unit} >= ${crossing.threshold}${unit}`;
}

/** Applies one event's counters to the session summary (errors, tasks, hangs, context). */
export function applyEventSummary(summary: DiagnosticsSummary, event: DiagEvent): void {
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
