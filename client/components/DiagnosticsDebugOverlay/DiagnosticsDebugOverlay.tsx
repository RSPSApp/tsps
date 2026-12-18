import { useCallback, useState, useSyncExternalStore } from "react";

import { DiagnosticsReport } from "./DiagnosticsReport";
import { getDiagnosticsStore } from "../../game/diagnostics/mobileDiagnostics";

function defaultOpen(): boolean {
    try {
        const params = new URLSearchParams(window.location.search);
        return params.has("diagnostics");
    } catch {
        return false;
    }
}

/**
 * The mobile diagnostics viewer, mounted only in explicit debug mode. Shows the whole startup
 * timeline, render samples, event log, and the retained previous/last-crash session, with JSON
 * copy/download for handoff.
 */
export function DiagnosticsDebugOverlay(): JSX.Element | null {
    const store = getDiagnosticsStore();
    const [open, setOpen] = useState(defaultOpen);
    const subscribe = useCallback(
        (listener: () => void) => (store ? store.subscribe(listener) : () => {}),
        [store],
    );
    const getSnapshot = useCallback(() => (store ? store.getVersion() : 0), [store]);
    useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
    if (!store) return null;

    const crashes = store.getCrashes();
    const crash = crashes.length > 0;
    if (!open) {
        return (
            <button
                type="button"
                onClick={() => setOpen(true)}
                style={{
                    position: "fixed",
                    right: "calc(10px + env(safe-area-inset-right))",
                    bottom: "calc(10px + env(safe-area-inset-bottom))",
                    zIndex: 2147482999,
                    background: crash ? "rgba(120,28,32,0.92)" : "rgba(18,24,48,0.9)",
                    color: "#eef1ff",
                    border: `1px solid ${crash ? "rgba(255,138,128,0.8)" : "rgba(142,167,255,0.55)"}`,
                    borderRadius: 10,
                    padding: "10px 13px",
                    fontSize: 13,
                    fontWeight: 600,
                    boxShadow: "0 6px 20px rgba(0,0,0,0.45)",
                    cursor: "pointer",
                    pointerEvents: "auto",
                }}
            >
                Diagnostics{crash ? ` · ${crashes.length} crash${crashes.length === 1 ? "" : "es"} saved` : ""}
            </button>
        );
    }

    return (
        <div
            style={{
                position: "fixed",
                inset: 8,
                zIndex: 2147483000,
                maxWidth: 920,
                margin: "0 auto",
                background: "rgba(12, 14, 24, 0.97)",
                color: "#eef1ff",
                border: "1px solid rgba(255,255,255,0.16)",
                borderRadius: 12,
                boxShadow: "0 16px 50px rgba(0,0,0,0.65)",
                display: "flex",
                flexDirection: "column",
                overflow: "hidden",
                fontFamily: "system-ui, -apple-system, sans-serif",
                pointerEvents: "auto",
            }}
        >
            <div
                style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                    padding: "10px 12px",
                    borderBottom: "1px solid rgba(255,255,255,0.16)",
                    background: "rgba(255,255,255,0.04)",
                }}
            >
                <strong style={{ fontSize: 15 }}>Mobile diagnostics</strong>
                <button
                    type="button"
                    onClick={() => setOpen(false)}
                    style={{
                        background: "rgba(255,255,255,0.1)",
                        color: "#eef1ff",
                        border: "1px solid rgba(255,255,255,0.2)",
                        borderRadius: 8,
                        padding: "7px 12px",
                        fontSize: 13,
                        cursor: "pointer",
                    }}
                >
                    Close
                </button>
            </div>
            <div style={{ padding: "4px 12px 14px", overflow: "auto", flex: 1 }}>
                <DiagnosticsReport store={store} />
            </div>
        </div>
    );
}
