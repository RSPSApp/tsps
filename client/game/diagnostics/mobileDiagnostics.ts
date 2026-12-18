import { collectEnvironment, startDiagnosticsCapture } from "./DiagnosticsCapture";
import { DiagnosticsStore } from "./DiagnosticsStore";
import type { AllocationOptions } from "./DiagnosticsAllocations";
import type { DiagnosticsStorage, DiagnosticsExport, DiagLevel, DiagPhase } from "./DiagnosticsTypes";

let store: DiagnosticsStore | undefined;
let detachCapture: (() => void) | undefined;
let exposed = false;

function resolveBrowserStorage(): DiagnosticsStorage | null {
    try {
        if (typeof window === "undefined") return null;
        return window.localStorage;
    } catch {
        return null;
    }
}

/** Starts the session recorder and browser capture once per page. */
export function startMobileDiagnostics(): DiagnosticsStore {
    if (store) return store;
    store = new DiagnosticsStore({
        storage: resolveBrowserStorage(),
        env: () => collectEnvironment(),
    });
    detachCapture = startDiagnosticsCapture(store);
    exposeDebugApi(store);
    return store;
}

export function getDiagnosticsStore(): DiagnosticsStore | undefined {
    return store;
}

export function diagMark(
    kind: string,
    message?: string,
    data?: Record<string, unknown>,
    level?: DiagLevel,
): void {
    store?.mark(kind, message, data, level);
}

export function diagAllocation(
    kind: string,
    deltaBytes: number,
    message: string,
    data?: Record<string, unknown>,
    options?: AllocationOptions,
): void {
    store?.allocation(kind, deltaBytes, message, data ?? {}, options);
}

export function diagPhase(name: string): (detail?: string) => void {
    if (!store) return () => {};
    return store.beginPhase(name);
}

export function diagEnv(patch: Record<string, unknown>): void {
    store?.updateEnvironment(patch);
}

export function diagState(state: string): void {
    store?.setState(state);
}

export function diagFlush(): void {
    store?.flush();
}

export function diagExportData(): DiagnosticsExport | undefined {
    return store?.exportData();
}

export function diagExportJson(pretty = true): string {
    return store?.exportJson(pretty) ?? "";
}

async function copyText(text: string): Promise<boolean> {
    if (!text) return false;
    try {
        if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
            return true;
        }
    } catch {}
    try {
        if (typeof document === "undefined") return false;
        const area = document.createElement("textarea");
        area.value = text;
        area.setAttribute("readonly", "true");
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        const ok = document.execCommand?.("copy") ?? false;
        document.body.removeChild(area);
        return ok;
    } catch {
        return false;
    }
}

/** Copies the handoff JSON to the clipboard (with a textarea fallback for older iOS). */
export async function copyDiagnostics(): Promise<boolean> {
    return copyText(diagExportJson(true));
}

/** Compact crash-handoff JSON for one session (newest crash by default). */
export function diagDigestJson(sessionId?: string, pretty = true): string {
    return store?.digestJson(sessionId, pretty) ?? "";
}

/** Copies the compact crash digest; returns its character length (0 on failure). */
export async function copyCrashDigest(sessionId?: string): Promise<number> {
    const json = diagDigestJson(sessionId, true);
    if (!json) return 0;
    return (await copyText(json)) ? json.length : 0;
}

/** Downloads the JSON file; also useful through Safari/Files on a phone. */
export function downloadDiagnostics(): boolean {
    const json = diagExportJson(true);
    if (!json || typeof document === "undefined") return false;
    try {
        const stamp = new Date().toISOString().replace(/[:.]/g, "-");
        const blob = new Blob([json], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = `osrs-diagnostics-${stamp}.json`;
        anchor.style.display = "none";
        document.body.appendChild(anchor);
        anchor.click();
        document.body.removeChild(anchor);
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
        return true;
    } catch {
        return false;
    }
}

export function clearSavedDiagnostics(): void {
    store?.clearSavedSessions();
}

function exposeDebugApi(diagnostics: DiagnosticsStore): void {
    if (exposed || typeof window === "undefined") return;
    exposed = true;
    const api = {
        get current() {
            return diagnostics.getSession();
        },
        get previous() {
            return diagnostics.getPrevious();
        },
        get lastCrash() {
            return diagnostics.getLastCrash();
        },
        get crashes() {
            return diagnostics.getCrashes();
        },
        get backgroundEvictions() {
            return diagnostics.getBackgroundEvictions();
        },
        exportData: () => diagnostics.exportData(),
        exportJson: (pretty = true) => diagnostics.exportJson(pretty),
        crashDigestJson: (sessionId?: string, pretty = true) =>
            diagnostics.digestJson(sessionId, pretty),
        digestData: (sessionId?: string) => diagnostics.digestData(sessionId),
        copyCrashDigest: (sessionId?: string) => copyCrashDigest(sessionId),
        download: () => downloadDiagnostics(),
        copy: () => copyDiagnostics(),
        flush: () => diagnostics.flush(),
        mark: (kind: string, message?: string, data?: Record<string, unknown>, level?: DiagLevel) =>
            diagnostics.mark(kind, message, data, level),
        clearSavedSessions: () => diagnostics.clearSavedSessions(),
        stop: () => {
            detachCapture?.();
            detachCapture = undefined;
        },
    };
    try {
        (window as unknown as { __osrsDiagnostics?: typeof api }).__osrsDiagnostics = api;
    } catch {}
}

export type { DiagPhase };
