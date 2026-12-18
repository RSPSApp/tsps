import { formatLogArgs, withoutTypedText, type ClientLogLevel } from "../plugins/bugreport/ClientLogBuffer";
import type { DiagnosticsStore } from "./DiagnosticsStore";

const CONSOLE_MAX_CHARS = 500;
const CONSOLE_WINDOW_MS = 1_000;
const CONSOLE_DUP_LIMIT = 3;
const CONSOLE_BUDGET: Record<ClientLogLevel, number> = {
    debug: 6,
    log: 12,
    info: 12,
    warn: Number.POSITIVE_INFINITY,
    error: Number.POSITIVE_INFINITY,
};

function truncateConsoleText(text: string): string {
    return text.length > CONSOLE_MAX_CHARS ? `${text.slice(0, CONSOLE_MAX_CHARS - 1)}…` : text;
}

/** Wraps console levels with bounded, flood-safe event capture. Returns a detach function. */
export function instrumentConsole(
    store: DiagnosticsStore,
    targetOverride?: Record<ClientLogLevel, (...args: unknown[]) => void>,
): () => void {
    const target = (targetOverride ??
        (typeof console !== "undefined" ? console : undefined)) as
        | Record<ClientLogLevel, (...args: unknown[]) => void>
        | undefined;
    if (!target) return () => {};
    const cleanups: Array<() => void> = [];
    let windowAt = Date.now();
    const used: Record<ClientLogLevel, number> = { debug: 0, log: 0, info: 0, warn: 0, error: 0 };
    let lastLevel: ClientLogLevel | undefined;
    let lastText = "";
    let duplicateCount = 0;
    let suppressed = 0;
    let suppressedLevel: ClientLogLevel | undefined;
    let suppressedSample = "";
    let pendingTimer: ReturnType<typeof setTimeout> | undefined;

    const flushSuppressed = (): void => {
        if (pendingTimer !== undefined) {
            clearTimeout(pendingTimer);
            pendingTimer = undefined;
        }
        if (suppressed === 0) return;
        const count = suppressed;
        const first = suppressedSample;
        const level = suppressedLevel;
        suppressed = 0;
        suppressedLevel = undefined;
        suppressedSample = "";
        try {
            store.mark(
                "console-suppressed",
                `${count} console messages suppressed${first ? ` (first: ${first})` : ""}`,
                { count, level, first },
                "info",
            );
        } catch {}
    };

    const noteSuppressed = (level: ClientLogLevel, text: string): void => {
        if (suppressed === 0) {
            suppressedSample = text.length > 120 ? `${text.slice(0, 119)}…` : text;
            suppressedLevel = level;
        } else if (suppressedLevel !== level) {
            suppressedLevel = undefined;
        }
        suppressed++;
        if (pendingTimer === undefined && typeof setTimeout === "function") {
            pendingTimer = setTimeout(() => {
                pendingTimer = undefined;
                flushSuppressed();
            }, CONSOLE_WINDOW_MS);
        }
    };

    for (const level of ["debug", "log", "info", "warn", "error"] as const) {
        const original = target[level];
        if (typeof original !== "function") continue;
        const wrapper = function (this: unknown, ...args: unknown[]): void {
            try {
                const now = Date.now();
                if (now - windowAt >= CONSOLE_WINDOW_MS) {
                    flushSuppressed();
                    windowAt = now;
                    used.debug = used.log = used.info = used.warn = used.error = 0;
                }
                const fullText = withoutTypedText(formatLogArgs(args));
                const text = truncateConsoleText(fullText);
                const limited = level !== "warn" && level !== "error";
                if (lastLevel === level && lastText === text) {
                    duplicateCount++;
                } else {
                    lastLevel = level;
                    lastText = text;
                    duplicateCount = 1;
                }
                const duplicateSuppressed = limited && duplicateCount > CONSOLE_DUP_LIMIT;
                const budgetSuppressed = limited && used[level] >= CONSOLE_BUDGET[level];
                if (duplicateSuppressed || budgetSuppressed) {
                    noteSuppressed(level, text);
                } else {
                    flushSuppressed();
                    used[level]++;
                    store.mark("console", text, undefined, level);
                    if (level === "error") store.flush();
                }
            } catch {}
            original.apply(this, args);
        };
        target[level] = wrapper;
        cleanups.push(() => {
            if (target[level] === wrapper) target[level] = original;
        });
    }
    return () => {
        flushSuppressed();
        for (const cleanup of cleanups) {
            try {
                cleanup();
            } catch {}
        }
    };
}
