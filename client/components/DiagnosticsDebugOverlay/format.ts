import type {
    DiagnosticsSessionData,
    DiagnosticsSummary,
    DiagEvent,
} from "../../game/diagnostics/DiagnosticsTypes";

export function fmtMs(ms: number | undefined): string {
    if (ms === undefined || !Number.isFinite(ms)) return "—";
    return ms >= 10_000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.round(ms)}ms`;
}

export function fmtTime(epochMs: number | undefined): string {
    if (!epochMs) return "—";
    try {
        return new Date(epochMs).toLocaleString();
    } catch {
        return String(epochMs);
    }
}

export function fmtNum(value: number | undefined, digits = 1): string {
    if (value === undefined || !Number.isFinite(value)) return "—";
    return Number.isInteger(value) ? String(value) : value.toFixed(digits);
}

export function fmtBytesMb(bytes: number | undefined, digits = 1): string {
    if (bytes === undefined || !Number.isFinite(bytes)) return "—";
    const mb = bytes / 1_048_576;
    return `${fmtNum(Math.round(mb * 100) / 100, digits)}MB`;
}

export function eventText(event: DiagEvent): string {
    const parts: string[] = [event.k];
    if (event.m) parts.push(event.m);
    if (event.d && Object.keys(event.d).length > 0) {
        let json = "";
        try {
            json = JSON.stringify(event.d);
        } catch {
            json = "{unreadable}";
        }
        if (json.length > 320) json = `${json.slice(0, 319)}…`;
        parts.push(json);
    }
    return parts.join(" · ");
}

export function summaryLines(session: DiagnosticsSessionData): Array<[string, string]> {
    const s: DiagnosticsSummary = session.summary;
    const lines: Array<[string, string]> = [
        ["Session", `${session.id} · started ${fmtTime(session.startedAt)}`],
        [
            "Ended",
            session.ended
                ? `${session.endReason ?? "clean"} at +${fmtMs(session.endedAt ? session.endedAt - session.startedAt : undefined)}`
                : `NOT CLEAN — last heartbeat ${fmtTime(session.heartbeat.at)} (+${fmtMs(session.heartbeat.elapsed)})`,
        ],
        ["Persisted", s.persisted ? "yes" : "no (storage unavailable or quota)"],
        ["Renderer / cache", `${s.renderer ?? session.env.renderer ?? "—"} · ${s.cache ?? (session.env.cache as string) ?? "—"}`],
        [
            "State",
            `${s.state ?? session.heartbeat.state ?? "—"} · logged in: ${
                (session.env as { loggedIn?: boolean }).loggedIn === undefined
                    ? "—"
                    : String((session.env as { loggedIn?: boolean }).loggedIn)
            }`,
        ],
        [
            "Events / phases / samples / crumbs",
            `${session.events.length} / ${session.phases.length} / ${session.samples.length} / ${session.crumbs?.length ?? 0}`,
        ],
        [
            "Errors / warnings",
            `${s.errors} / ${s.warnings} · context lost ${s.contextLost} · render errors ${s.renderErrors}`,
        ],
        [
            "Hangs / long tasks",
            `${s.hangs} (max ${fmtMs(s.maxHangMs)}) / ${s.longTasks} (total ${fmtMs(s.longTaskMs)}, max ${fmtMs(s.maxLongTaskMs)})`,
        ],
        [
            "FPS / frames",
            `avg ${fmtNum(s.avgFps)} · min ${fmtNum(s.minFps)} · slow>25ms ${s.slowFrames} · max frame ${fmtMs(s.maxFrameMs)}`,
        ],
        [
            "Memory peaks",
            [
                s.maxGeoMB !== undefined ? `geo ${fmtNum(s.maxGeoMB, 1)}MB` : undefined,
                s.maxCanvasMB !== undefined ? `canvas ${fmtNum(s.maxCanvasMB, 1)}MB` : undefined,
                s.maxSceneMB !== undefined ? `scene ${fmtNum(s.maxSceneMB, 1)}MB` : undefined,
                s.maxTexLoaded !== undefined
                    ? `tex ${s.maxTexLoaded}/${s.maxTexTotal ?? "?"}`
                    : undefined,
                s.maxCacheMB !== undefined ? `cache ${fmtNum(s.maxCacheMB, 1)}MB` : undefined,
                s.maxImgCount !== undefined ? `images ${s.maxImgCount}` : undefined,
                s.maxHeapMB !== undefined ? `heap ${fmtNum(s.maxHeapMB, 1)}MB` : undefined,
                s.maxMaps !== undefined
                    ? `maps ${s.maxMaps}/${s.maxLoadedMaps ?? "?"}`
                    : undefined,
            ]
                .filter(Boolean)
                .join(" · ") || "—",
        ],
    ];
    if (session.recovery) {
        const r = session.recovery;
        lines.splice(1, 0, [
            "Recovery",
            `unclean shutdown detected ${fmtTime(r.detectedAt)}; last heartbeat +${fmtMs(r.lastElapsedMs)}, silent ${fmtMs(r.silentMs)}`,
        ]);
    }
    return lines;
}
