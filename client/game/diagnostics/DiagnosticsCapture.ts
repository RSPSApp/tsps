import { formatLogArgs, withoutTypedText, type ClientLogLevel } from "../plugins/bugreport/ClientLogBuffer";
import type { DiagnosticsStore } from "./DiagnosticsStore";

type ConsoleLike = Record<ClientLogLevel, (...args: unknown[]) => void>;
type NavigatorExtras = Navigator & { deviceMemory?: number; standalone?: boolean };

function safe<T>(read: () => T, fallback?: T): T | undefined {
    try {
        return read();
    } catch {
        return fallback;
    }
}

function describeError(error: unknown): string {
    if (error instanceof Error) return error.stack || `${error.name}: ${error.message}`;
    return formatLogArgs([error]);
}

/** Environment facts useful when a mobile bug cannot be reproduced on a desktop browser. */
export function collectEnvironment(): Record<string, unknown> {
    if (typeof window === "undefined" || typeof navigator === "undefined") return {};
    const nav = navigator as NavigatorExtras;
    const visual = safe(() => {
        const vp = window.visualViewport;
        return vp
            ? { w: Math.round(vp.width * 10) / 10, h: Math.round(vp.height * 10) / 10, scale: vp.scale }
            : undefined;
    });
    const memory = safe(
        () =>
            (performance as Performance & { memory?: { jsHeapSizeLimit?: number } }).memory
                ?.jsHeapSizeLimit,
    );
    return {
        ua: safe(() => nav.userAgent),
        platform: safe(() => nav.platform),
        language: safe(() => nav.language),
        standalone: safe(() => nav.standalone === true || window.matchMedia?.("(display-mode: standalone)").matches),
        touch: safe(() => nav.maxTouchPoints ?? 0),
        hardwareConcurrency: safe(() => nav.hardwareConcurrency),
        deviceMemoryGb: safe(() => nav.deviceMemory),
        jsHeapLimitMB: memory !== undefined ? Math.round((memory / 1_048_576) * 10) / 10 : undefined,
        dpr: safe(() => window.devicePixelRatio),
        screen: safe(() => ({ w: screen.width, h: screen.height, orientation: screen.orientation?.type })),
        window: safe(() => ({ w: window.innerWidth, h: window.innerHeight })),
        visualViewport: visual,
        url: safe(() => `${location.pathname}${location.search}`),
    };
}

/** Navigation timing + paint + resource summary from the browser's performance timeline. */
export function capturePageTimings(store: DiagnosticsStore, flush = false): void {
    if (typeof performance === "undefined") return;
    try {
        const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
        if (nav) {
            store.mark("page-timing", "navigation", {
                type: nav.type,
                protocol: nav.nextHopProtocol,
                redirectMs: Math.round(nav.redirectEnd - nav.redirectStart),
                dnsMs: Math.round(nav.domainLookupEnd - nav.domainLookupStart),
                connectMs: Math.round(nav.connectEnd - nav.connectStart),
                requestMs: Math.round(nav.responseStart - nav.requestStart),
                responseMs: Math.round(nav.responseEnd - nav.responseStart),
                domInteractiveMs: Math.round(nav.domInteractive),
                domContentLoadedMs: Math.round(nav.domContentLoadedEventEnd),
                loadMs: Math.round(nav.loadEventEnd),
                transferKb: Math.round((nav.transferSize || 0) / 1024),
            }, "info");
        }
        const paints = performance.getEntriesByType("paint");
        if (paints.length > 0) {
            const timings: Record<string, number> = {};
            for (const paint of paints) timings[paint.name] = Math.round(paint.startTime);
            store.mark("page-timing", "paint", timings, "info");
        }
    } catch {}
    if (flush) store.flush();
}

function captureResources(store: DiagnosticsStore): void {
    if (typeof performance === "undefined" || typeof performance.getEntriesByType !== "function") return;
    try {
        const entries = performance.getEntriesByType("resource") as PerformanceResourceTiming[];
        if (entries.length === 0) return;
        const slow = entries
            .slice()
            .sort((a, b) => b.duration - a.duration)
            .slice(0, 6)
            .map((entry) => ({
                name: entry.name.length > 120 ? `${entry.name.slice(0, 119)}…` : entry.name,
                ms: Math.round(entry.duration),
                kb: Math.round((entry.transferSize || 0) / 1024),
                initiator: entry.initiatorType,
            }));
        const totalKb = Math.round(entries.reduce((sum, entry) => sum + (entry.transferSize || 0), 0) / 1024);
        store.mark("resources", `${entries.length} requests, ${totalKb}KB transferred`, { count: entries.length, totalKb, slow }, "info");
    } catch {}
}

export function recordGpuInfo(store: DiagnosticsStore, gl: WebGLRenderingContext | WebGL2RenderingContext): void {
    try {
        const debug = gl.getExtension("WEBGL_debug_renderer_info");
        const vendor = debug ? gl.getParameter(debug.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR);
        const renderer = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
        const maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE);
        const contextAttributes = safe(() => gl.getContextAttributes());
        const limits = {
            maxTextureSize: Number(maxTexture) || 0,
            maxRenderbufferSize: Number(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE)) || 0,
            maxViewportDims: safe(() => Array.from(gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array)),
            maxTextureImageUnits: Number(gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS)) || 0,
            maxCombinedTextureImageUnits: Number(gl.getParameter(gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS)) || 0,
        };
        const extensions = safe(() => gl.getSupportedExtensions());
        store.updateEnvironment({
            gpu: {
                vendor: typeof vendor === "string" ? vendor : String(vendor),
                renderer: typeof renderer === "string" ? renderer : String(renderer),
                maxTextureSize: Number(maxTexture) || 0,
                contextAttributes,
                limits,
                extensions: extensions?.slice(0, 80),
                extensionCount: extensions?.length,
            },
        });
        store.mark("gpu-info", `${vendor} / ${renderer}`, { maxTextureSize: maxTexture }, "info");
    } catch (error) {
        store.mark("gpu-info", `failed: ${describeError(error)}`, {}, "warn");
    }
}

/** Attaches console/error/timing/lifecycle capture. Returns a detach function. */
export function startDiagnosticsCapture(store: DiagnosticsStore): () => void {
    const cleanups: Array<() => void> = [];
    const windowEvents = typeof window !== "undefined" ? window : undefined;
    const documentEvents = typeof document !== "undefined" ? document : undefined;

    const consoleTarget = (typeof console !== "undefined" ? console : undefined) as unknown as ConsoleLike;
    if (consoleTarget) {
        for (const level of ["debug", "log", "info", "warn", "error"] as const) {
            const original = consoleTarget[level];
            if (typeof original !== "function") continue;
            const wrapper = function (this: unknown, ...args: unknown[]): void {
                try {
                    const text = withoutTypedText(formatLogArgs(args));
                    store.mark("console", text, undefined, level);
                    if (level === "error") store.flush();
                } catch {}
                original.apply(this, args);
            };
            consoleTarget[level] = wrapper;
            cleanups.push(() => {
                if (consoleTarget[level] === wrapper) consoleTarget[level] = original;
            });
        }
    }

    const onError = (event: ErrorEvent): void => {
        store.mark(
            "uncaught-error",
            event.message || describeError(event.error),
            {
                file: event.filename,
                line: event.lineno,
                col: event.colno,
                stack: event.error instanceof Error ? event.error.stack?.slice(0, 4000) : undefined,
            },
            "error",
        );
        store.flush();
    };
    const onRejection = (event: PromiseRejectionEvent): void => {
        store.mark("unhandled-rejection", describeError(event.reason), {}, "error");
        store.flush();
    };
    const onContextLost = (event: Event): void => {
        const canvas = event.target instanceof HTMLCanvasElement ? event.target : undefined;
        store.mark("context-lost", "WebGL context lost", {
            canvas: canvas ? `${canvas.width}x${canvas.height}` : undefined,
        }, "error");
        store.flush();
    };
    const onContextRestored = (): void => {
        store.mark("context-restored", "WebGL context restored", {}, "info");
        store.flush();
    };
    const onContextCreationError = (event: Event): void => {
        store.mark("context-creation-error", "WebGL context creation error", {
            status: (event as WebGLContextEvent).statusMessage,
        }, "error");
        store.flush();
    };
    const onVisibility = (): void => {
        const hidden = !!document.hidden;
        store.mark("visibility", hidden ? "hidden" : "visible", { visibilityState: document.visibilityState }, "info");
        store.flush();
    };
    const onPageHide = (event: PageTransitionEvent): void => {
        store.mark("lifecycle", `pagehide persisted=${event.persisted}`, {}, "info");
        store.end(event.persisted ? "pagehide-bfcache" : "pagehide");
    };
    const onPageShow = (event: PageTransitionEvent): void => {
        if (event.persisted) store.resume("pageshow-bfcache");
        store.mark("lifecycle", `pageshow persisted=${event.persisted}`, {}, "info");
    };
    const onBeforeUnload = (): void => {
        store.flush();
    };
    const onFreeze = (): void => {
        store.mark("lifecycle", "freeze", {}, "info");
        store.flush();
    };
    const onResume = (): void => {
        store.mark("lifecycle", "resume", {}, "info");
        store.flush();
    };
    const onOnline = (): void => {
        store.mark("network", "online", {}, "info");
    };
    const onOffline = (): void => {
        store.mark("network", "offline", {}, "warn");
    };

    windowEvents?.addEventListener("error", onError);
    windowEvents?.addEventListener("unhandledrejection", onRejection);
    windowEvents?.addEventListener("webglcontextlost", onContextLost, true);
    windowEvents?.addEventListener("webglcontextrestored", onContextRestored, true);
    windowEvents?.addEventListener("webglcontextcreationerror", onContextCreationError, true);
    windowEvents?.addEventListener("pagehide", onPageHide);
    windowEvents?.addEventListener("pageshow", onPageShow);
    windowEvents?.addEventListener("beforeunload", onBeforeUnload);
    windowEvents?.addEventListener("online", onOnline);
    windowEvents?.addEventListener("offline", onOffline);
    documentEvents?.addEventListener("visibilitychange", onVisibility);
    documentEvents?.addEventListener("freeze", onFreeze);
    documentEvents?.addEventListener("resume", onResume);
    cleanups.push(() => {
        windowEvents?.removeEventListener("error", onError);
        windowEvents?.removeEventListener("unhandledrejection", onRejection);
        windowEvents?.removeEventListener("webglcontextlost", onContextLost, true);
        windowEvents?.removeEventListener("webglcontextrestored", onContextRestored, true);
        windowEvents?.removeEventListener("webglcontextcreationerror", onContextCreationError, true);
        windowEvents?.removeEventListener("pagehide", onPageHide);
        windowEvents?.removeEventListener("pageshow", onPageShow);
        windowEvents?.removeEventListener("beforeunload", onBeforeUnload);
        windowEvents?.removeEventListener("online", onOnline);
        windowEvents?.removeEventListener("offline", onOffline);
        documentEvents?.removeEventListener("visibilitychange", onVisibility);
        documentEvents?.removeEventListener("freeze", onFreeze);
        documentEvents?.removeEventListener("resume", onResume);
    });

    // Long tasks are the main-thread hitches (GC, layout, scene build) that mobile players see.
    try {
        if (typeof PerformanceObserver !== "undefined" && PerformanceObserver.supportedEntryTypes?.includes("longtask")) {
            const observer = new PerformanceObserver((list) => {
                for (const entry of list.getEntries()) {
                    const ms = Math.round(entry.duration);
                    if (ms < 50) continue;
                    store.mark("long-task", `long task ${ms}ms`, {
                        ms,
                        name: entry.name,
                        start: Math.round(entry.startTime),
                    }, "warn");
                    if (ms >= 1000) store.flush();
                }
            });
            observer.observe({ entryTypes: ["longtask"] });
            cleanups.push(() => observer.disconnect());
        }
    } catch {}

    if (windowEvents) {
        const onLoad = (): void => {
            capturePageTimings(store, true);
            setTimeout(() => captureResources(store), 1_500);
        };
        if (document.readyState === "complete") onLoad();
        else windowEvents.addEventListener("load", onLoad);
        cleanups.push(() => windowEvents.removeEventListener("load", onLoad));
    }

    // Heartbeat: writes a tiny liveness record every second and flushes changed data.
    const timer = (typeof setInterval !== "undefined" ? setInterval : undefined)?.(() => {
        store.heartbeat();
    }, 1_000);
    if (timer !== undefined) cleanups.push(() => clearInterval(timer as unknown as ReturnType<typeof setInterval>));

    store.mark("capture-start", "diagnostics capture attached", {
        readyState: safe(() => document.readyState),
        timingOrigin: safe(() => Math.round(performance.timeOrigin)),
    }, "info");
    return () => {
        for (const cleanup of cleanups) {
            try {
                cleanup();
            } catch {}
        }
    };
}
