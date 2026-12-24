import assert from "node:assert/strict";

import { RenderStats } from "../game/render/RenderStats";

// With ?profile the frame recorder counts and times the script that rebuilds the box at the
// pointer. The recorder is made when its module loads, so the page comes first.
Object.assign(globalThis, {
    window: { location: { search: "?profile" } },
    document: { addEventListener() {} },
});

async function main() {
    const { recorder } = await import("../common/debug/FrameRecorder");
    const { WidgetTransmitProcessor } = await import("../game/widgets/WidgetTransmitProcessor");
    assert.ok(recorder);
    const box = { uid: 1, onTimer: [4725] };
    const processor = new WidgetTransmitProcessor({
        getWidgetManager: () => ({
            getActiveTimerWidgets: () => [box],
            isTimerWidgetActive: () => true,
        }) as any,
        getTransmitCycles: () => ({}) as any,
        getCs2Vm: () => ({ runScriptEvent: () => true }) as any,
        queueScriptEvent: () => {},
        executeScriptListener: () => undefined,
    } as any);
    processor.processWidgetTimers();

    const frame = (x: number, entry: string) => {
        recorder.begin("webgpu", "high", new RenderStats());
        processor.runMouseFollowingTimers(x, 10);
        processor.runMouseFollowingTimersForEntry(entry);
        recorder.end();
        return recorder.snapshot().traceEvents.at(-1)!.args!;
    };
    assert.equal(frame(10, "Chop down|Tree|1").tooltipRuns, 2, "the pointer moved, then the entry changed");
    assert.equal(frame(11, "Chop down|Tree|1").tooltipRuns, 1, "only the pointer moved");
    const still = frame(11, "Chop down|Tree|1");
    assert.equal(still.tooltipRuns, undefined, "nothing changed");
    assert.equal(still.tooltipMs, undefined);
    console.log("The frame recorder counts the tooltip script's runs");
}
void main();
