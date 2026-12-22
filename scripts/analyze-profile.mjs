import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

const mean = xs => xs.reduce((sum, x) => sum + x, 0) / xs.length;
const round = value => Math.round(value * 100) / 100;
const highest = (entries, n) => entries.sort((a, b) => b[1] - a[1]).slice(0, n);

function correlation(pairs) {
    if (pairs.length < 10) return;
    const x = mean(pairs.map(p => p[0])), y = mean(pairs.map(p => p[1]));
    let xy = 0, xx = 0, yy = 0;
    for (const [a, b] of pairs) {
        xy += (a - x) * (b - y);
        xx += (a - x) ** 2;
        yy += (b - y) ** 2;
    }
    if (xx && yy) return xy / Math.sqrt(xx * yy);
}

// Work timed inside a stage. Each is its own time only, so they can be added up.
const details = ["uiCheckMs", "uiTreeMs", "uiOverlayMs", "uiCopyMs", "uiInputMs",
    "tooltipMs", "hoverPickMs", "overlayEntriesMs", "highlightMs"];

/** How often the interface was redrawn, how much of it, where the time went, and why in full. */
function interfaceRedraws(frames, reasonNames) {
    const known = frames.filter(f => f.uiRedraw !== undefined);
    if (!known.length) return; // Recorded before these fields existed, or logged out.
    const average = (rows, key) => round(mean(rows.map(f => f[key] ?? 0)));
    console.log("Interface redraws (mean per frame of that kind)");
    console.table(["none", "menu", "partial", "full"].flatMap((redraw, mode) => {
        const rows = known.filter(f => f.uiRedraw === mode);
        if (!rows.length) return [];
        return [{
            redraw, frames: rows.length, "frames%": round(100 * rows.length / known.length), jsMs: average(rows, "js"),
            "area%": round(100 * mean(rows.map(f => (f.uiPixels ?? 0) / (f.width * f.height || 1)))),
            rects: average(rows, "uiRects"), trees: average(rows, "uiTrees"), tooltipRuns: average(rows, "tooltipRuns"),
            ...Object.fromEntries(details.map(key => [key, average(rows, key)])),
        }];
    }));
    const reasons = {};
    for (const f of known) reasonNames.forEach((name, bit) => {
        if (f.uiRedraw === 3 && f.uiFullReasons & (1 << bit)) reasons[name] = (reasons[name] ?? 0) + 1;
    });
    if (Object.keys(reasons).length) console.log("Reasons for full redraws (frames)", reasons);
}

/** The visit before the frames: did maps, textures and memory keep growing while exploring? */
function sessionGrowth(samples) {
    if (samples.length < 2) return;
    const first = samples[0], last = samples.at(-1);
    console.log(`Session timeline (${samples.length} samples over ${round((last.at - first.at) / 60)} min)`);
    console.table(["loadedMaps", "textures", "geometryBytes", "heapMB", "npcs", "players"].flatMap(key => {
        const values = samples.map(s => s[key]).filter(v => v !== undefined);
        if (!values.length) return [];
        const start = values[0], end = values.at(-1), peak = Math.max(...values);
        return [{ key, start: round(start), end: round(end), peak: round(peak), change: round(end - start) }];
    }));
}

function analyze(path) {
    const bytes = readFileSync(path);
    const { traceEvents, tsps } = JSON.parse((bytes[0] === 31 && bytes[1] === 139 ? gunzipSync(bytes) : bytes).toString());
    if (tsps?.version !== 1) throw Error("Expected a TSPS frame recording");
    const frames = [];
    const totals = new Map();
    const session = [];
    for (const event of traceEvents) {
        const ms = event.dur / 1000;
        if (event.ph === "C") {
            if (event.name === "Session") session.push({ at: event.ts / 1e6, ...event.args });
        } else if (event.name === "Frame") {
            frames.push({ ...event.args, at: event.ts / 1e6, js: ms, phases: {} });
        } else {
            frames.at(-1).phases[event.name] = ms;
            totals.set(event.name, (totals.get(event.name) ?? 0) + ms);
        }
    }
    // A long interval ends at the *next* callback. Pair it with the preceding render.
    const rows = frames.slice(1).flatMap((frame, i) => frame.intervalMs > 0
        ? [{ ...frames[i], interval: frame.intervalMs, tickMs: frame.tickMs, skippedNext: frame.skipped }] : []);
    if (!rows.length) throw Error("Recording has no consecutive frames");
    rows.sort((a, b) => b.interval - a.interval);
    const intervals = rows.map(r => r.interval);
    const percentile = p => intervals[intervals.length - Math.ceil(p * intervals.length)];
    const summary = {
        FPS: 1000 / mean(intervals),
        "1% low FPS": 1000 / mean(intervals.slice(0, Math.ceil(intervals.length / 100))),
        medianMs: percentile(.5), p95Ms: percentile(.95), p99Ms: percentile(.99),
        meanJsMs: mean(rows.map(r => r.js)),
        heldPct: 100 * mean(rows.map(r => r.held || 0)),
    };
    console.log(path, tsps, frames.length, "frames");
    const stages = highest([...totals], 10);
    console.log("Mean stage time per frame (ms)", Object.fromEntries(stages.map(([k,v]) => [k, round(v / frames.length)])));
    interfaceRedraws(frames, tsps.uiFullReasons ?? []);
    sessionGrowth(session);
    const correlations = [];
    for (const key of ["js", "tickMs", "mapsApplied", "pendingMaps", "visibleMaps", "players", "npcs",
        "uploadBytes", "minimapMs", "uiPixels", ...details, "triangles", "batches", ...totals.keys()]) {
        const pairs = rows.map(r => [r[key] ?? r.phases[key] ?? 0, r.interval]);
        const value = correlation(pairs);
        if (value !== undefined) correlations.push([key, value]);
    }
    console.log("Strongest positive interval correlations (Pearson r)",
        Object.fromEntries(highest(correlations.filter(([, r]) => r > 0), 6).map(([k,v]) => [k, round(v)])));
    console.table(rows.slice(0, 20).map(r => ({
        second: round(r.at), tile: r.x === undefined ? "–" : [r.x,r.y,r.plane].join(","),
        intervalMs: round(r.interval), budgetMs: round(r.budgetMs), skipped: r.skippedNext,
        jsMs: round(r.js), ticksMs: round(r.tickMs ?? 0), otherMs: round(Math.max(0, r.interval - r.js - (r.tickMs ?? 0))),
        held: r.held, mapsApplied: r.mapsApplied ?? 0,
        stagesMs: highest(Object.entries(r.phases), 3).map(([k,v]) => k + "=" + round(v)).join(" "),
    })));
    return summary;
}

const files = process.argv.slice(2);
if (!files.length || files.length > 2) {
    console.error("Usage: node scripts/analyze-profile.mjs before.json[.gz] [after.json[.gz]]");
    process.exitCode = 1;
} else {
    const [before, after] = files.map(analyze);
    console.table(Object.keys(before).map(metric => ({
        metric, first: round(before[metric]),
        ...(after && { second: round(after[metric]), change: round(after[metric] - before[metric]) }),
    })));
}
