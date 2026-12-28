import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { FrameRecorder, recorder, UI_FULL, UI_REDRAW } from "../common/debug/FrameRecorder";
import { RenderStats } from "../game/render/RenderStats";

function frame(r: FrameRecorder, start: number, interval = 33, budget = 33) {
    const stats = new RenderStats();
    stats.frameTime = interval;
    stats.frameBudgetMs = budget;
    r.begin("webgpu", "auto-mobile", stats, start);
    r.mark("mapApply", start + 1);
    r.add("mapsApplied", 1);
    r.add("mapsApplied", 1);
    r.end(start + 4);
}

test("opt-in, chronological ring, microsecond spans, missing fields and expiration", () => {
    assert.equal(recorder, undefined);
    const r = new FrameRecorder(2);
    frame(r, 0);
    frame(r, 33);
    frame(r, 66);
    const events = r.snapshot(70).traceEvents.filter(e => e.ph === "X");
    // Times count from the visit's first timeline sample, which the overwritten first frame took.
    assert.deepEqual(events.map(e => [e.name, e.ts - 29000, e.dur]), [
        ["Frame", 0, 4000], ["mapApply", 1000, 3000],
        ["Frame", 33000, 4000], ["mapApply", 34000, 3000],
    ]);
    assert.equal(events[0].args!.mapsApplied, 2);
    assert.equal(events[0].args!.gpuSampleMs, undefined);
    assert.equal(r.snapshot(30067).traceEvents.filter(e => e.ph === "X").length, 0);
});

test("exclude resume gaps, respect low FPS caps and preserve the incident after wrap", () => {
    const r = new FrameRecorder(4);
    r.auto = true;
    frame(r, 0);
    frame(r, 100, 100, 100);
    r.interrupt();
    frame(r, 500, 400);
    assert.equal(r.triggered, false);
    assert.equal(r.snapshot(505).traceEvents.at(-2)?.args?.intervalMs, undefined);
    frame(r, 600, 100);
    assert.equal(r.triggered, true);
    frame(r, 3599);
    assert.equal(r.incident, undefined);
    frame(r, 3600);
    for (let t = 3650; t < 3900; t += 33) frame(r, t);
    assert.ok(r.incident!().traceEvents.some(e => e.args?.intervalMs === 100));
    assert.ok(!r.snapshot(3900).traceEvents.some(e => e.args?.intervalMs === 100));
});

test("analyzer reads plain and compressed exports and compares FPS", () => {
    const dir = mkdtempSync(join(tmpdir(), "tsps-profile-"));
    try {
        const first = join(dir, "first.json"), second = join(dir, "second.json.gz");
        const r = new FrameRecorder(4);
        frame(r, 0);
        frame(r, 40, 40);
        writeFileSync(first, JSON.stringify(r.snapshot(50)));
        frame(r, 60, 20);
        writeFileSync(second, gzipSync(JSON.stringify(r.snapshot(70))));
        const result = execFileSync(process.execPath, [join(__dirname, "../../scripts/analyze-profile.mjs"), first, second], {encoding: "utf8"});
        assert.match(result, /FPS.*25.*33\.33.*8\.33/);
        assert.match(result, /mapApply=3/);
    } finally { rmSync(dir, {recursive: true}); }
});

test("simulation work belongs to the next interval and presets start a clean buffer", () => {
    const r = new FrameRecorder(5);
    frame(r, 0);
    r.noteTicks(1, 1.5);
    r.noteTicks(2, 0.75);
    frame(r, 33);
    frame(r, 66);
    const frames = r.snapshot(70).traceEvents.filter(e => e.name === "Frame");
    assert.equal(frames[1].args?.tickMs, 2.25);
    assert.equal(frames[1].args?.ticks, 3);
    assert.equal(frames[2].args?.tickMs, 0);
    r.begin("webgl", "low", new RenderStats(), 120);
    r.end(123);
    const trace = r.snapshot(125);
    assert.equal(trace.traceEvents.filter(e => e.ph === "X").length, 1);
    assert.equal(trace.tsps.renderer, "webgl");
    assert.equal(trace.traceEvents[0].args?.intervalMs, undefined);
});

test("timed work counts once, for the innermost field, and never leaks into the next frame", () => {
    const r = new FrameRecorder(4);
    const stats = new RenderStats();
    r.begin("webgpu", "high", stats, 0);
    r.push("uiTreeMs", 1);
    r.push("uiOverlayMs", 3);
    r.pop(7);
    r.pop(8);
    r.push("uiTreeMs", 10);
    r.pop(12);
    r.push("uiCopyMs", 13); // a draw that threw never pops
    r.end(20);
    r.begin("webgpu", "high", stats, 30);
    r.pop(35);
    r.end(40);
    const [first, second] = r.snapshot(50).traceEvents.filter(e => e.ph === "X");
    assert.equal(first.args!.uiTreeMs, 5, "1-3, 7-8 and 10-12");
    assert.equal(first.args!.uiOverlayMs, 4);
    assert.equal(second.args!.uiCopyMs, undefined);
});

test("saving a recording leaves its own stutter out of the intervals", () => {
    const r = new FrameRecorder(8);
    r.auto = true;
    frame(r, 0);
    r.saving = true;
    frame(r, 100, 100);
    frame(r, 133);
    r.saving = false;
    r.interrupt();
    frame(r, 166);
    frame(r, 199);
    const intervals = r.snapshot(210).traceEvents.filter(e => e.name === "Frame").map(e => e.args!.intervalMs);
    assert.deepEqual(intervals, [undefined, undefined, undefined, undefined, 33]);
    assert.equal(r.triggered, false, "nor is it captured as a spike");
});

test("full redraw reasons are exported in bit order", () => {
    Object.values(UI_FULL).forEach((bit, i) => assert.equal(bit, 1 << i));
    assert.deepEqual(new FrameRecorder(1).snapshot().tsps.uiFullReasons, Object.keys(UI_FULL));
});

test("analyzer reports interface redraws with the reasons stored in the file", () => {
    const dir = mkdtempSync(join(tmpdir(), "tsps-profile-"));
    try {
        const r = new FrameRecorder(4);
        const redraw = (start: number, mode: number, pixels: number, bits: number) => {
            const stats = new RenderStats();
            stats.frameTime = 10;
            r.begin("webgpu", "high", stats, start);
            r.set("width", 100);
            r.set("height", 10);
            r.set("uiRedraw", mode);
            r.set("uiPixels", pixels);
            r.set("uiFullReasons", bits);
            r.end(start + 4);
        };
        redraw(0, UI_REDRAW.partial, 250, 0);
        redraw(10, UI_REDRAW.full, 1000, UI_FULL.overlaySet | UI_FULL.noRects);
        redraw(20, UI_REDRAW.full, 1000, UI_FULL.noRects);
        const path = join(dir, "ui.json");
        writeFileSync(path, JSON.stringify(r.snapshot(30)));
        const result = execFileSync(process.execPath, [join(__dirname, "../../scripts/analyze-profile.mjs"), path], {encoding: "utf8"});
        assert.match(result, /'partial' *│ 1 *│ 33\.33 *│ 4 *│ 25 /);
        assert.match(result, /'full' *│ 2 *│ 66\.67 *│ 4 *│ 100 /);
        assert.match(result, /overlaySet: 1, noRects: 2/);
    } finally { rmSync(dir, {recursive: true}); }
});
