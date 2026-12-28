import assert from "node:assert/strict";

// The renderer paces capped output from requestAnimationFrame timestamps. A debt accumulator
// used to drift out of phase with the display and alternate short and long frames (0 then 2
// skipped callbacks), and burst after a stall. These tests feed a virtual display clock and
// check that the rendered cadence stays even and recovers from a long frame without a burst.

const canvas: any = {
    width: 100,
    height: 100,
    style: {},
    tabIndex: 0,
    clientWidth: 100,
    clientHeight: 100,
    getBoundingClientRect: () => ({ width: 100, height: 100 }),
};
(globalThis as any).document = {
    createElement: () => canvas,
    addEventListener() {},
    removeEventListener() {},
    hidden: false,
};
(globalThis as any).requestAnimationFrame = () => 1;
(globalThis as any).cancelAnimationFrame = () => {};

async function main(): Promise<void> {
    const { Renderer } = await import("../game/render/Renderer");

    class TestRenderer extends Renderer {
        rendered: number[] = [];
        async init() {}
        cleanUp() {}
        render(time: number) {
            this.rendered.push(time);
        }
    }

    function run(fpsLimit: number, times: number[]): number[] {
        const renderer = new TestRenderer();
        renderer.fpsLimit = fpsLimit;
        renderer.start();
        for (const time of times) renderer.frameCallback(time);
        renderer.stop();
        return renderer.rendered;
    }

    // 60 Hz display with vsync jitter just below 1/60 s, capped to 30 FPS: every rendered frame
    // must stay on the two-vsync cadence, never occasionally dropping to three vsyncs (50 ms).
    const jittered60 = Array.from({ length: 181 }, (_, i) => i * 16.65 + (i % 2 ? 0.08 : -0.08));
    const thirty = run(30, jittered60);
    const thirtyIntervals = thirty.slice(1).map((t, i) => t - thirty[i]);
    assert.ok(thirty.length >= 88 && thirty.length <= 92, `about 90 rendered frames, got ${thirty.length}`);
    assert.ok(thirtyIntervals.every((ms) => ms > 32 && ms < 35), `even 30 FPS cadence, got ${thirtyIntervals.slice(0, 12)}`);
    const mean30 = thirtyIntervals.reduce((a, b) => a + b, 0) / thirtyIntervals.length;
    assert.ok(Math.abs(mean30 - 1000 / 30) < 0.5, `30 FPS average, got ${mean30}`);

    // 90 Hz to 60 FPS: alternate two and one vsyncs, averaging 60 FPS instead of locking to 45.
    const ninety = Array.from({ length: 181 }, (_, i) => i * (1000 / 90));
    const sixty = run(60, ninety);
    const sixtyIntervals = sixty.slice(1).map((t, i) => t - sixty[i]);
    const mean60 = sixtyIntervals.reduce((a, b) => a + b, 0) / sixtyIntervals.length;
    assert.ok(Math.abs(mean60 - 1000 / 60) < 1, `60 FPS average on 90 Hz, got ${mean60}`);
    assert.ok(sixtyIntervals.every((ms) => ms > 10 && ms < 24), `no missed vsync bursts, got ${sixtyIntervals.slice(0, 12)}`);

    // 120 Hz to 30 FPS: exactly every fourth callback, evenly.
    const oneTwenty = Array.from({ length: 241 }, (_, i) => i * (1000 / 120));
    const thirtyOn120 = run(30, oneTwenty);
    const intervals120 = thirtyOn120.slice(1).map((t, i) => t - thirtyOn120[i]);
    assert.ok(intervals120.every((ms) => Math.abs(ms - 1000 / 30) < 0.2), `30 FPS on 120 Hz, got ${intervals120.slice(0, 8)}`);

    // A 200 ms stall renders once and then waits for the next budget, rather than bursting.
    const stall = run(30, [0, 16.7, 33.3, 50, 66.7, 266.7, 283.3, 300, 316.7, 333.3, 350]);
    assert.deepEqual(stall.map((t) => Math.round(t)), [0, 33, 67, 267, 300, 333]);
    assert.ok(stall[4] - stall[3] >= 32, "after a stall the next frame waits a full budget");

    console.log("Renderer pacing regression test passed");
}

void main();
