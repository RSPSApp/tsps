import { getCanvasCssSize } from "../../common/utils/DeviceUtil";
import { RenderStats } from "./RenderStats";

function isResizeDebug(): boolean {
    try {
        return window.__RESIZE_DEBUG__ === true;
    } catch {
        return false;
    }
}

function resizeCanvas(renderer: Renderer) {
    const canvas = renderer.canvas;
    const { width: cssW, height: cssH } = getCanvasCssSize(canvas);
    const resolutionScale = renderer.getCanvasResolutionScale(cssW, cssH);
    const safeResolutionScale =
        Number.isFinite(resolutionScale) && resolutionScale > 0 ? resolutionScale : 1;
    const width = Math.max(1, Math.round(cssW * safeResolutionScale));
    const height = Math.max(1, Math.round(cssH * safeResolutionScale));

    const changed = canvas.width !== width || canvas.height !== height;
    if (changed && isResizeDebug()) {
        // eslint-disable-next-line no-console
        console.log(
            `[resize] measure -> css=${Math.round(cssW)}x${Math.round(cssH)} ` +
                `canvas=${width}x${height} prev=${canvas.width}x${canvas.height}`,
        );
    }

    if (changed) {
        canvas.width = width;
        canvas.height = height;
        for (const listener of renderer.canvasResizeListeners) listener();
        return true;
    }

    return false;
}

export abstract class Renderer {
    readonly canvasResizeListeners = new Set<() => void>();
    canvas: HTMLCanvasElement;
    animationId: number | undefined;
    running: boolean = false;

    fpsLimit: number = 120;

    stats: RenderStats = new RenderStats();

    private _resizeObs?: ResizeObserver;
    private _timeoutId?: ReturnType<typeof setTimeout>;
    private _initPromise?: Promise<void>;
    private _useTimeout: boolean = false;
    private _nextFrameTimeMs: number | undefined;
    private _pacingFpsLimit: number = -1;

    constructor() {
        this.canvas = document.createElement("canvas");
        this.canvas.style.width = "100%";
        this.canvas.style.height = "100%";
        this.canvas.tabIndex = 0;
    }

    abstract init(): Promise<void>;

    initOnce(): Promise<void> {
        return (this._initPromise ??= this.init());
    }

    abstract cleanUp(): void;

    start() {
        if (this.running) return;
        this.running = true;
        this._nextFrameTimeMs = undefined;
        this._pacingFpsLimit = -1;
        this._updateVisibilityMode();
        this._scheduleNextFrame();
        if (this.runInBackground) {
            document.addEventListener("visibilitychange", this._onVisibilityChange);
        }
    }

    stop() {
        this.running = false;
        this._nextFrameTimeMs = undefined;
        this._pacingFpsLimit = -1;
        document.removeEventListener("visibilitychange", this._onVisibilityChange);
        if (this.animationId !== undefined) {
            cancelAnimationFrame(this.animationId);
            this.animationId = undefined;
        }
        if (this._timeoutId !== undefined) {
            clearTimeout(this._timeoutId);
            this._timeoutId = undefined;
        }
        this.cleanUp();
        // Disconnect observer if attached
        try {
            this._resizeObs?.disconnect();
            this._resizeObs = undefined;
        } catch {}
    }

    private _onVisibilityChange = () => {
        if (!this.running || !this.runInBackground) return;
        const wasTimeout = this._useTimeout;
        this._updateVisibilityMode();
        // If switching from timeout to RAF, cancel timeout and start RAF
        if (wasTimeout && !this._useTimeout) {
            if (this._timeoutId !== undefined) {
                clearTimeout(this._timeoutId);
                this._timeoutId = undefined;
            }
            this._scheduleNextFrame();
        }
        // If switching from RAF to timeout, cancel RAF and start timeout
        else if (!wasTimeout && this._useTimeout) {
            if (this.animationId !== undefined) {
                cancelAnimationFrame(this.animationId);
                this.animationId = undefined;
            }
            this._scheduleNextFrame();
        }
    };

    private _updateVisibilityMode() {
        this._useTimeout = this.runInBackground && document.hidden;
    }

    private _recordSchedulerCallback(
        time: DOMHighResTimeStamp,
        viaTimeout: boolean,
        fpsLimit: number,
    ) {
        const budgetMs = fpsLimit > 0 ? 1000 / fpsLimit : 0;
        this.stats.noteFrameCallback(time, { viaTimeout, frameBudgetMs: budgetMs });
    }

    protected getEffectiveFpsLimit(): number {
        const raw = Number(this.fpsLimit);
        if (!Number.isFinite(raw)) return 0;
        const limit = raw | 0;
        return limit > 0 ? limit : 0;
    }

    private _scheduleNextFrame() {
        if (!this.running) return;
        const fpsLimit = this.getEffectiveFpsLimit();
        if (this._useTimeout) {
            const targetMs = fpsLimit > 0 ? 1000 / fpsLimit : 16;
            this._timeoutId = setTimeout(() => {
                this._timeoutId = undefined;
                this.frameCallback(performance.now());
            }, targetMs);
        } else {
            this.animationId = requestAnimationFrame(this.frameCallback);
        }
    }

    onResize(width: number, height: number) {}

    /**
     * Return the internal backing-store scale for the canvas.
     * Default is CSS pixel parity; renderers can override for HiDPI paths.
     */
    getCanvasResolutionScale(_cssWidth: number, _cssHeight: number): number {
        return 1;
    }

    // Public hook for hosts/observers to force size check immediately (no RAF delay)
    forceResize = () => {
        const resized = resizeCanvas(this);
        if (isResizeDebug()) {
            // eslint-disable-next-line no-console
            console.log(
                `[resize] forceResize running=${this.running} -> ${this.canvas.width}x${this.canvas.height}`,
            );
        }
        // Always call onResize if dimensions changed, even before running
        // This ensures WebGL resources are sized correctly during init
        if (resized) {
            this.onResize(this.canvas.width, this.canvas.height);
        }
    };

    frameCallback = (time: DOMHighResTimeStamp) => {
        try {
            if (this.shouldSkipFrame(time)) {
                return;
            }

            const fpsLimit = this.getEffectiveFpsLimit();
            const usingTimeoutScheduler = this._useTimeout;
            this._recordSchedulerCallback(time, usingTimeoutScheduler, fpsLimit);

            // Pace capped rendering against a fixed schedule of due times, also requiring a
            // minimum elapsed time since the last render. A debt accumulator can drift out of
            // phase with the display and alternate short and long frames (0 then 2 skipped
            // callbacks), and burst after a stall. The due time avoids aliasing when the
            // display refresh is not a multiple of the target (90 Hz at 60 FPS); the elapsed
            // floor keeps a slightly fast display (e.g. 59.94 Hz at 30 FPS) on every second
            // vsync instead of drifting into an occasional 50 ms frame. Snap the schedule
            // forward after a missed budget so a stall never causes a catch-up burst.
            if (usingTimeoutScheduler) {
                this._nextFrameTimeMs = undefined;
            } else if (fpsLimit > 0) {
                if (this._pacingFpsLimit !== fpsLimit) {
                    this._pacingFpsLimit = fpsLimit;
                    this._nextFrameTimeMs = undefined;
                }
                const frameBudgetMs = 1000 / fpsLimit;
                const toleranceMs = Math.min(2, frameBudgetMs * 0.1);
                const dueMs = this._nextFrameTimeMs;
                const lastMs = this.stats.lastFrameTime;
                if (dueMs !== undefined && lastMs !== undefined) {
                    const elapsedMs = time - lastMs;
                    if (elapsedMs < frameBudgetMs - toleranceMs && time + toleranceMs < dueMs) {
                        this.stats.noteLimiterSkip(Math.max(0, dueMs - time));
                        return;
                    }
                }
                if (dueMs === undefined) {
                    this._nextFrameTimeMs = time + frameBudgetMs;
                } else {
                    let next = dueMs + frameBudgetMs;
                    if (next > time + frameBudgetMs) next = time + frameBudgetMs;
                    if (next <= time - frameBudgetMs) next = time + frameBudgetMs;
                    this._nextFrameTimeMs = next;
                }
            } else {
                this._nextFrameTimeMs = undefined;
                this._pacingFpsLimit = fpsLimit;
            }

            // Only a rendered frame needs the canvas size; skipped callbacks should not force
            // a layout read on every display refresh.
            const resized = resizeCanvas(this);
            if (resized) {
                if (isResizeDebug()) {
                    // eslint-disable-next-line no-console
                    console.log(`[resize] raf -> ${this.canvas.width}x${this.canvas.height}`);
                }
                this.onResize(this.canvas.width, this.canvas.height);
            }

            const deltaTime = this.stats.getDeltaTime(time);

            this.stats.update(time);

            this.renderFrame(time, deltaTime, resized);

            this.onFrameEnd();
        } finally {
            if (this.running) {
                this._scheduleNextFrame();
            }
        }
    };

    private renderFrame(time: DOMHighResTimeStamp, deltaTime: DOMHighResTimeStamp, resized: boolean): void {
        this.onRenderStart();
        try {
            this.render(time, deltaTime, resized);
        } finally {
            this.onRenderEnd();
        }
    }

    /** Around every `render`, also one that throws. */
    protected onRenderStart(): void {}
    protected onRenderEnd(): void {}

    abstract render(
        time: DOMHighResTimeStamp,
        deltaTime: DOMHighResTimeStamp,
        resized: boolean,
    ): void;

    onFrameEnd() {
        this.stats.onFrameEnd();
    }

    /**
     * Force an immediate render, bypassing FPS limiter.
     * Used for loading screen progress updates.
     */
    forceImmediateRender(): void {
        if (!this.running) return;
        const time = performance.now();
        const fpsLimit = this.getEffectiveFpsLimit();
        this._nextFrameTimeMs = fpsLimit > 0 && !this._useTimeout ? time + 1000 / fpsLimit : undefined;
        const resized = resizeCanvas(this);
        if (resized) {
            this.onResize(this.canvas.width, this.canvas.height);
        }
        // Bypass FPS limiter - render immediately
        const deltaTime = this.stats.getDeltaTime(time);
        this.stats.update(time);
        this.renderFrame(time, deltaTime, resized);
        this.onFrameEnd();
    }

    /** When true, continue rendering even when the tab is hidden/backgrounded. */
    runInBackground: boolean = true;

    /** Draws nothing, so that the last picture stays: a replay that jumps. */
    frozen = false;

    protected shouldSkipFrame(time: DOMHighResTimeStamp): boolean {
        if (this.frozen) return true;
        // Allow background rendering when runInBackground is enabled
        if (this.runInBackground) {
            return false;
        }
        try {
            if (typeof document !== "undefined") {
                const doc = document as Document & {
                    webkitHidden?: boolean;
                    webkitVisibilityState?: DocumentVisibilityState;
                };
                const hidden = doc.hidden || doc.webkitHidden === true;
                const visibilityState =
                    typeof doc.visibilityState === "string"
                        ? doc.visibilityState
                        : doc.webkitVisibilityState;
                if (hidden || visibilityState === "hidden") {
                    this.stats.lastFrameTime = time;
                    return true;
                }
            }
        } catch {
            // Ignore visibility errors and continue rendering
        }
        return false;
    }

    // Helper for React hosts to attach a ResizeObserver to this canvas element.
    // Observes the canvas' content box so changes in parent/layout propagate.
    attachResizeObserver(): void {
        if (this._resizeObs) return;
        try {
            this._resizeObs = new ResizeObserver(() => this.forceResize());
            this._resizeObs.observe(this.canvas);
        } catch {
            // Older browsers: no-op; RAF path will still resize
        }
    }
}
