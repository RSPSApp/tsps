import { useCallback, useState, useSyncExternalStore, type CSSProperties } from "react";

import type { DiagnosticsStore } from "../../game/diagnostics/DiagnosticsStore";
import {
    clearSavedDiagnostics,
    copyCrashDigest,
    copyDiagnostics,
    diagFlush,
    downloadDiagnostics,
} from "../../game/diagnostics/mobileDiagnostics";
import { fmtMs, fmtTime } from "./format";
import {
    colors,
    Crumbs,
    EventLog,
    RenderSamples,
    Section,
    Summary,
    Timeline,
} from "./DiagnosticsSections";

const buttonStyle: CSSProperties = {
    background: "rgba(142,167,255,0.18)",
    color: colors.text,
    border: `1px solid ${colors.border}`,
    borderRadius: 8,
    padding: "8px 11px",
    fontSize: 13,
    cursor: "pointer",
};

export function DiagnosticsReport({ store }: { store: DiagnosticsStore }): JSX.Element {
    const subscribe = useCallback((listener: () => void) => store.subscribe(listener), [store]);
    const getSnapshot = useCallback(() => store.getVersion(), [store]);
    useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
    const [view, setView] = useState<string>("current");
    const [notice, setNotice] = useState("");
    const current = store.getSession();
    const previous = store.getPrevious();
    const crashes = store.getCrashes();
    const crashIndex = view.startsWith("crash-") ? Number(view.slice(6)) : -1;
    const selectedCrash = crashIndex >= 0 ? crashes[crashIndex] : undefined;
    const session = selectedCrash ?? (view === "previous" && previous ? previous : current);
    const activeView = selectedCrash ? view : view === "previous" && previous ? "previous" : "current";

    let crashNumber = 0;
    const tabs: Array<[string, string, boolean]> = [
        ["current", "Current", true],
        [
            "previous",
            previous
                ? `Previous${
                      previous.recovery?.classification === "background-eviction"
                          ? " (backgrounded)"
                          : previous.recovery
                            ? " (crash)"
                            : ""
                  }`
                : "Previous",
            !!previous,
        ],
        ...crashes.map((crash, index): [string, string, boolean] => {
            if (crash.recovery?.classification === "background-eviction") {
                return [`crash-${index}`, `Backgrounded ${index + 1}`, true];
            }
            crashNumber++;
            return [
                `crash-${index}`,
                crashNumber === 1 ? "Last crash" : `Crash ${crashNumber}`,
                true,
            ];
        }),
    ];
    const lastCrash = store.getLastCrash();
    const backgroundEvictions = store.getBackgroundEvictions();
    const selectedBackground =
        session.recovery?.classification === "background-eviction" ||
        selectedCrash?.recovery?.classification === "background-eviction";

    const doAction = async (label: string, action: () => boolean | Promise<boolean>): Promise<void> => {
        try {
            const ok = await action();
            setNotice(ok ? `${label} OK` : `${label} failed`);
        } catch (error) {
            setNotice(`${label} failed: ${error instanceof Error ? error.message : String(error)}`);
        }
    };

    return (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {tabs.map(([id, label, enabled]) => (
                    <button
                        key={id}
                        type="button"
                        disabled={!enabled}
                        onClick={() => setView(id)}
                        style={{
                            ...buttonStyle,
                            opacity: enabled ? 1 : 0.35,
                            background: activeView === id ? "rgba(142,167,255,0.38)" : buttonStyle.background,
                        }}
                    >
                        {label}
                    </button>
                ))}
            </div>
            {lastCrash && (
                <div
                    style={{
                        border: "1px solid rgba(255,138,128,0.5)",
                        background: "rgba(255,138,128,0.12)",
                        borderRadius: 8,
                        padding: "8px 10px",
                        fontSize: 12.5,
                    }}
                >
                    <strong style={{ color: colors.danger }}>Crash data retained.</strong> Previous page did not shut
                    down cleanly; last heartbeat +{fmtMs(lastCrash.recovery?.lastElapsedMs)} at{" "}
                    {fmtTime(lastCrash.recovery?.lastHeartbeatAt ?? lastCrash.heartbeat.at)}
                    {lastCrash.recovery?.silentMs !== undefined
                        ? ` (${fmtMs(lastCrash.recovery.silentMs)} before reload)`
                        : ""}
                    . {crashNumber > 1
                        ? `${crashNumber} crashes are retained; use the crash tabs to view them. `
                        : "Select “Last crash” and copy/download the JSON for handoff."}
                </div>
            )}
            {selectedBackground && (
                <div
                    style={{
                        border: `1px solid ${colors.border}`,
                        background: colors.panel,
                        borderRadius: 8,
                        padding: "8px 10px",
                        fontSize: 12.5,
                        color: colors.muted,
                    }}
                >
                    Session ended while backgrounded (page was hidden; treated as a background eviction, not a
                    crash).
                    {session.recovery?.hiddenMs !== undefined
                        ? ` Hidden for ${fmtMs(session.recovery.hiddenMs)} before the last heartbeat.`
                        : ""}
                </div>
            )}
            {!lastCrash && backgroundEvictions.length > 0 && !selectedBackground && (
                <div
                    style={{
                        border: `1px solid ${colors.border}`,
                        background: colors.panel,
                        borderRadius: 8,
                        padding: "8px 10px",
                        fontSize: 12.5,
                        color: colors.muted,
                    }}
                >
                    {backgroundEvictions.length} backgrounded session
                    {backgroundEvictions.length === 1 ? "" : "s"} retained (not counted as a crash).
                </div>
            )}
            {session.recovery || session.crumbs?.length ? (
                <Section
                    title={
                        session.recovery
                            ? session.recovery.classification === "background-eviction"
                                ? "Last actions before backgrounding"
                                : "Last actions before crash"
                            : "Recent actions"
                    }
                >
                    <Crumbs session={session} />
                </Section>
            ) : null}
            <Summary session={session} />
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                <button
                    type="button"
                    style={buttonStyle}
                    onClick={() => {
                        void (async () => {
                            const chars = await copyCrashDigest(session.id);
                            setNotice(
                                chars > 0
                                    ? `Crash digest copied (${(chars / 1024).toFixed(1)} KB)`
                                    : "Copy crash digest failed",
                            );
                        })();
                    }}
                >
                    Copy crash digest
                </button>
                <button type="button" style={buttonStyle} onClick={() => void doAction("Copy JSON", copyDiagnostics)}>
                    Copy JSON
                </button>
                <button
                    type="button"
                    style={buttonStyle}
                    onClick={() => void doAction("Download JSON", downloadDiagnostics)}
                >
                    Download JSON
                </button>
                <button
                    type="button"
                    style={buttonStyle}
                    onClick={() => {
                        diagFlush();
                        setNotice("Flushed");
                    }}
                >
                    Flush now
                </button>
                <button
                    type="button"
                    style={buttonStyle}
                    onClick={() => {
                        clearSavedDiagnostics();
                        setView("current");
                        setNotice("Saved sessions cleared");
                    }}
                >
                    Clear saved sessions
                </button>
            </div>
            {notice ? (
                <div role="status" style={{ fontSize: 12.5, color: colors.accent }}>
                    {notice}
                </div>
            ) : null}
            <Section title="Startup timeline (phases)">
                <Timeline session={session} />
            </Section>
            <Section title="How the game rendered (1s samples)">
                <RenderSamples session={session} />
            </Section>
            <Section title="Event log">
                <EventLog session={session} />
            </Section>
            <details style={{ marginTop: 8 }}>
                <summary style={{ cursor: "pointer", fontSize: 12.5, color: colors.muted }}>
                    Environment snapshot
                </summary>
                <pre
                    style={{
                        whiteSpace: "pre-wrap",
                        wordBreak: "break-word",
                        fontSize: 11.5,
                        background: colors.panel,
                        padding: 8,
                        borderRadius: 8,
                        maxHeight: 220,
                        overflow: "auto",
                    }}
                >
                    {JSON.stringify(session.env, null, 2)}
                </pre>
            </details>
        </div>
    );
}

export function diagnosticsPanelStyle(): CSSProperties {
    return {
        position: "fixed",
        inset: 8,
        zIndex: 2147483000,
        maxWidth: 900,
        margin: "0 auto",
        background: colors.bg,
        color: colors.text,
        border: `1px solid ${colors.border}`,
        borderRadius: 12,
        boxShadow: "0 16px 50px rgba(0,0,0,0.65)",
        padding: 12,
        overflow: "auto",
        fontFamily: "system-ui, -apple-system, sans-serif",
        pointerEvents: "auto",
    };
}
