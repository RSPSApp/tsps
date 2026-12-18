import { useMemo, useState, type ReactNode } from "react";

import type { DiagnosticsSessionData } from "../../game/diagnostics/DiagnosticsTypes";
import { eventText, fmtBytesMb, fmtMs, fmtNum, summaryLines } from "./format";

export const colors = {
    bg: "rgba(12, 14, 24, 0.97)",
    panel: "rgba(255,255,255,0.055)",
    border: "rgba(255,255,255,0.16)",
    text: "#eef1ff",
    muted: "rgba(238,241,255,0.68)",
    accent: "#8ea7ff",
    danger: "#ff8a80",
    warn: "#ffd180",
};

function levelColor(level: string | undefined): string {
    if (level === "error") return colors.danger;
    if (level === "warn") return colors.warn;
    if (level === "info") return colors.accent;
    return colors.text;
}

export function Section({ title, children }: { title: string; children: ReactNode }): JSX.Element {
    return (
        <section style={{ marginTop: 14 }}>
            <h3 style={{ margin: "0 0 6px", fontSize: 14, color: colors.accent }}>{title}</h3>
            {children}
        </section>
    );
}

export function Summary({ session }: { session: DiagnosticsSessionData }): JSX.Element {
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

export function Timeline({ session }: { session: DiagnosticsSessionData }): JSX.Element {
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

export function RenderSamples({ session }: { session: DiagnosticsSessionData }): JSX.Element {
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
                        <th style={{ padding: "5px 6px" }}>geo</th>
                        <th style={{ padding: "5px 6px" }}>tex</th>
                        <th style={{ padding: "5px 6px" }}>gpu tex/fb</th>
                        <th style={{ padding: "5px 6px" }}>cache</th>
                        <th style={{ padding: "5px 6px" }}>img</th>
                        <th style={{ padding: "5px 6px" }}>decoded</th>
                        <th style={{ padding: "5px 6px" }}>ui/audio/wasm</th>
                        <th style={{ padding: "5px 6px" }}>maps</th>
                        <th style={{ padding: "5px 6px" }}>tris</th>
                        <th style={{ padding: "5px 6px" }}>canvas/scene</th>
                        <th style={{ padding: "5px 6px" }}>canvas/scene MB</th>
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
                            <td style={{ padding: "4px 6px" }}>{fmtBytesMb(sample.geoBytes)}</td>
                            <td style={{ padding: "4px 6px" }}>{sample.texLoaded ?? 0}/{sample.texTotal ?? 0}</td>
                            <td style={{ padding: "4px 6px", whiteSpace: "nowrap" }}>
                                {fmtBytesMb(sample.gpuTexBytes)} / {fmtBytesMb(sample.gpuFbBytes)}
                            </td>
                            <td style={{ padding: "4px 6px" }}>
                                {sample.cacheMb !== undefined ? `${sample.cacheMb}MB` : "—"}
                                {sample.cacheSparseMb !== undefined || sample.cacheFilesMb !== undefined
                                    ? ` (${fmtNum(sample.cacheSparseMb)}/${fmtNum(sample.cacheFilesMb)})`
                                    : ""}
                            </td>
                            <td style={{ padding: "4px 6px" }}>
                                {sample.imgCount ?? "—"}
                                {sample.imgMb !== undefined ? ` (${sample.imgMb}MB)` : ""}
                            </td>
                            <td style={{ padding: "4px 6px" }}>{fmtBytesMb(sample.imgDecBytes)}</td>
                            <td style={{ padding: "4px 6px", whiteSpace: "nowrap" }}>
                                {fmtBytesMb(sample.uiBytes)} / {fmtBytesMb(sample.audioBytes)} /{" "}
                                {fmtBytesMb(sample.wasmBytes)}
                            </td>
                            <td style={{ padding: "4px 6px" }}>{sample.maps ?? 0}/{sample.loadedMaps ?? 0}</td>
                            <td style={{ padding: "4px 6px" }}>{sample.tris ?? 0}</td>
                            <td style={{ padding: "4px 6px", whiteSpace: "nowrap" }}>
                                {sample.w}x{sample.h} / {sample.sw}x{sample.sh}
                            </td>
                            <td style={{ padding: "4px 6px", whiteSpace: "nowrap" }}>
                                {fmtBytesMb(sample.canvasBytes)} / {fmtBytesMb(sample.sceneBytes)}
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

export function Crumbs({ session }: { session: DiagnosticsSessionData }): JSX.Element {
    const crumbs = session.crumbs ?? [];
    if (crumbs.length === 0) {
        return <span style={{ color: colors.muted, fontSize: 12.5 }}>No breadcrumbs recorded.</span>;
    }
    return (
        <div
            style={{
                maxHeight: 180,
                overflow: "auto",
                border: `1px solid ${colors.border}`,
                borderRadius: 8,
                padding: "4px 8px",
                fontSize: 11.5,
                lineHeight: 1.4,
                fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
            }}
        >
            {crumbs.map((crumb, index) => (
                <div key={`${crumb.t}-${index}`} style={{ color: levelColor(crumb.l), wordBreak: "break-word" }}>
                    <span style={{ color: colors.muted }}>+{fmtMs(crumb.t)} </span>
                    {eventText(crumb)}
                </div>
            ))}
        </div>
    );
}

export function EventLog({ session }: { session: DiagnosticsSessionData }): JSX.Element {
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
