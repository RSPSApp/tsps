import { useCallback, useMemo, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";

import type { DiagnosticsStore } from "../../game/diagnostics/DiagnosticsStore";
import {
    clearSavedDiagnostics,
    copyDiagnostics,
    diagFlush,
    downloadDiagnostics,
} from "../../game/diagnostics/mobileDiagnostics";
import type { DiagnosticsSessionData } from "../../game/diagnostics/DiagnosticsTypes";
import { eventText, fmtMs, fmtNum, fmtTime, summaryLines } from "./format";

const colors = {
    bg: "rgba(12, 14, 24, 0.97)",
    panel: "rgba(255,255,255,0.055)",
    border: "rgba(255,255,255,0.16)",
    text: "#eef1ff",
    muted: "rgba(238,241,255,0.68)",
    accent: "#8ea7ff",
    danger: "#ff8a80",
    warn: "#ffd180",
};

const buttonStyle: CSSProperties = {
    background: "rgba(142,167,255,0.18)",
    color: colors.text,
    border: `1px solid ${colors.border}`,
    borderRadius: 8,
    padding: "8px 11px",
    fontSize: 13,
    cursor: "pointer",
};

function levelColor(level: string | undefined): string {
    if (level === "error") return colors.danger;
    if (level === "warn") return colors.warn;
    if (level === "info") return colors.accent;
    return colors.text;
}

function Section({ title, children }: { title: string; children: ReactNode }): JSX.Element {
    return (
        <section style={{ marginTop: 14 }}>
            <h3 style={{ margin: "0 0 6px", fontSize: 14, color: colors.accent }}>{title}</h3>
            {children}
        </section>
    );
}

function Summary({ session }: { session: DiagnosticsSessionData }): JSX.Element {
    return (
        <div style={{ display: "grid", gap: 4 }}>
            {summaryLines(session).map(([label, value]) => (
                <div
                    key={label}
                    style={{
                        display: "grid",
                        gridTemplateColumns: "minmax(84px, 132px) minmax(0, 1fr)",
                        gap: 8,
                        fontSize: 12.5,
                        lineHeight: 1.35,
                    }}
                >
                    <span style={{ color: colors.muted }}>{label}</span>
                    <span style={{ wordBreak: "break-word", minWidth: 0 }}>{value}</span>
                </div>
            ))}
        </div>
    );
}

function Timeline({ session }: { session: DiagnosticsSessionData }): JSX.Element {
    const phases = useMemo(() => [...session.phases].sort((a, b) => a.t - b.t), [session.phases]);
    if (phases.length === 0) return <span style={{ color: colors.muted, fontSize: 12.5 }}>No phases recorded.</span>;
    return (
        <div style={{ maxHeight: 220, overflow: "auto", border: `1px solid ${colors.border}`, borderRadius: 8 }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                <thead>
                    <tr style={{ color: colors.muted, textAlign: "left" }}>
                        <th style={{ padding: "5px 7px" }}>Start</th>
                        <th style={{ padding: "5px 7px" }}>Duration</th>
                        <th style={{ padding: "5px 7px" }}>Phase</th>
                        <th style={{ padding: "5px 7px" }}>Detail</th>
                    </tr>
                </thead>
                <tbody>
                    {phases.map((phase, index) => (
                        <tr key={`${phase.n}-${phase.t}-${index}`} style={{ borderTop: `1px solid ${colors.border}` }}>
                            <td style={{ padding: "4px 7px", whiteSpace: "nowrap" }}>+{fmtMs(phase.t)}</td>
                            <td style={{ padding: "4px 7px", whiteSpace: "nowrap" }}>{fmtMs(phase.ms)}</td>
                            <td style={{ padding: "4px 7px" }}>{phase.n}</td>
                            <td style={{ padding: "4px 7px", color: colors.muted }}>{phase.d ?? ""}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

function RenderSamples({ session }: { session: DiagnosticsSessionData }): JSX.Element {
    const samples = session.samples.slice(-120);
    if (samples.length === 0) {
        return <span style={{ color: colors.muted, fontSize: 12.5 }}>No render samples yet.</span>;
    }
    return (
        <div style={{ maxHeight: 230, overflow: "auto", border: `1px solid ${colors.border}`, borderRadius: 8 }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11.5, fontVariantNumeric: "tabular-nums" }}>
                <thead>
                    <tr style={{ color: colors.muted, textAlign: "right" }}>
                        <th style={{ padding: "5px 6px", textAlign: "left" }}>t</th>
                        <th style={{ padding: "5px 6px" }}>FPS</th>
                        <th style={{ padding: "5px 6px" }}>frame avg/max</th>
                        <th style={{ padding: "5px 6px" }}>JS avg/max</th>
                        <th style={{ padding: "5px 6px" }}>slow 25/50</th>
                        <th style={{ padding: "5px 6px" }}>heap</th>
                        <th style={{ padding: "5px 6px" }}>maps</th>
                        <th style={{ padding: "5px 6px" }}>tris</th>
                        <th style={{ padding: "5px 6px" }}>canvas/scene</th>
                    </tr>
                </thead>
                <tbody>
                    {samples.map((sample, index) => (
                        <tr key={`${sample.t}-${index}`} style={{ borderTop: `1px solid ${colors.border}` }}>
                            <td style={{ padding: "4px 6px", textAlign: "left" }}>+{fmtMs(sample.t)}</td>
                            <td style={{ padding: "4px 6px" }}>{fmtNum(sample.fps)}</td>
                            <td style={{ padding: "4px 6px" }}>{fmtNum(sample.frame)}/{fmtNum(sample.maxFrame)}</td>
                            <td style={{ padding: "4px 6px" }}>{fmtNum(sample.js)}/{fmtNum(sample.maxJs)}</td>
                            <td style={{ padding: "4px 6px" }}>{sample.slow25 ?? 0}/{sample.slow50 ?? 0}</td>
                            <td style={{ padding: "4px 6px" }}>{sample.heap !== undefined ? `${sample.heap}MB` : "—"}</td>
                            <td style={{ padding: "4px 6px" }}>{sample.maps ?? 0}/{sample.loadedMaps ?? 0}</td>
                            <td style={{ padding: "4px 6px" }}>{sample.tris ?? 0}</td>
                            <td style={{ padding: "4px 6px", whiteSpace: "nowrap" }}>
                                {sample.w}x{sample.h} / {sample.sw}x{sample.sh}
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

function EventLog({ session }: { session: DiagnosticsSessionData }): JSX.Element {
    const [errorsOnly, setErrorsOnly] = useState(false);
    const events = useMemo(() => {
        const list = errorsOnly
            ? session.events.filter(
                  (event) =>
                      event.l === "warn" ||
                      event.l === "error" ||
                      /error|crash|hang|context|long-task|frame-stall/.test(event.k),
              )
            : session.events;
        return list.slice(-300);
    }, [session.events, errorsOnly]);
    return (
        <div>
            <label style={{ display: "inline-flex", gap: 6, alignItems: "center", fontSize: 12.5, marginBottom: 6 }}>
                <input type="checkbox" checked={errorsOnly} onChange={(event) => setErrorsOnly(event.target.checked)} />
                Only problems / errors
                {session.events.length > events.length ? ` (showing last ${events.length} of ${session.events.length})` : ""}
            </label>
            <div
                style={{
                    maxHeight: 240,
                    overflow: "auto",
                    border: `1px solid ${colors.border}`,
                    borderRadius: 8,
                    padding: "4px 8px",
                    fontSize: 11.5,
                    lineHeight: 1.4,
                    fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
                }}
            >
                {events.length === 0 ? (
                    <div style={{ color: colors.muted }}>No matching events.</div>
                ) : (
                    events.map((event, index) => (
                        <div key={index} style={{ color: levelColor(event.l), wordBreak: "break-word" }}>
                            <span style={{ color: colors.muted }}>+{fmtMs(event.t)} </span>
                            {eventText(event)}
                        </div>
                    ))
                )}
            </div>
        </div>
    );
}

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

    const tabs: Array<[string, string, boolean]> = [
        ["current", "Current", true],
        ["previous", previous ? `Previous${previous.recovery ? " (crash)" : ""}` : "Previous", !!previous],
        ...crashes.map((_crash, index): [string, string, boolean] => [
            `crash-${index}`,
            index === 0 ? "Last crash" : `Crash ${index + 1}`,
            true,
        ]),
    ];
    const lastCrash = crashes[0];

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
                    . {crashes.length > 1
                        ? `${crashes.length} crashes are retained; use the crash tabs to view them. `
                        : "Select “Last crash” and copy/download the JSON for handoff."}
                </div>
            )}
            <Summary session={session} />
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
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
