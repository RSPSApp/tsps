import { strict as assert } from "node:assert";

import { RealtimeMidiSynth } from "../game/audio/music/realtime/RealtimeMidiSynth";

// A Forgotten Religion (track 639) holds the sustain pedal on two channels from start to end, so
// their notes never end: over 600 play after four minutes, most decayed to nothing. The audio
// thread worked out every sample of all of them, fell behind, and the music slowed and crackled.
// A silent note must cost no sample reads, keep its place, and be heard again when it has volume.

const RATE = 48000;
const LOOP = 1000;

function processor(): { p: any; reads: () => number } {
    let Processor: any;
    const code = (RealtimeMidiSynth.prototype as any).getWorkletProcessorCode.call({});
    new Function("AudioWorkletProcessor", "registerProcessor", "sampleRate", code)(
        class {
            port = { onmessage: null, postMessage() {} };
        },
        (_name: string, cls: any) => (Processor = cls),
        RATE,
    );
    const p = new Processor();
    let count = 0;
    // A ramp, so the output tells the position.
    const ramp = Array.from({ length: LOOP }, (_, i) => i / LOOP);
    const samples = new Proxy(ramp, {
        get(target, key) {
            if (typeof key === "string" && /^\d/.test(key)) count++;
            return Reflect.get(target, key);
        },
    });
    p.handleMessage({
        type: "loadSample", index: 1, samples, sampleRate: RATE,
        looped: true, loopStart: 0, loopEnd: LOOP,
    });
    return { p, reads: () => count };
}

const note = (key: number, extra = {}) => ({
    type: "noteOn", channel: 0, key, velocity: 100, sampleIndex: 1, basePitch: 0, patchVolume: 128,
    pan: 64, exclusiveClass: -1, looped: true, loopStart: 0, loopEnd: 0, sampleRate: RATE,
    volumeEnvelope: null, releaseEnvelope: null, decayRate: 0, volumeEnvRate: 0, releaseEnvRate: 0,
    decayModifier: 0, vibratoDepth: 0, vibratoRate: 0, vibratoDelay: 0, ...extra,
});
const control = (controller: number, value: number, extra = {}) => ({
    type: "controlChange", channel: 0, controller, value, ...extra,
});

let block = 0;
function play(p: any): Float32Array {
    (globalThis as any).currentTime = (block++ * 128) / RATE;
    const left = new Float32Array(128);
    p.process([], [[left, new Float32Array(128)]], {});
    return left;
}

{
    const { p, reads } = processor();
    p.handleMessage(control(64, 127));
    for (let key = 0; key < 100; key++) {
        p.handleMessage(note(key, { decayRate: 127 }));
        p.handleMessage({ type: "noteOff", channel: 0, key });
    }
    assert.ok(play(p).some((v) => v !== 0), "the notes sound at first");
    for (let i = 0; i < 6000; i++) play(p);
    assert.equal(p.activeNotes.length, 100, "the pedal holds every note");
    const before = reads();
    play(p);
    assert.equal(reads() - before, 0, "decayed notes are not read");
}

{
    // Silent for a while, then heard again in the middle of a block.
    const { p } = processor();
    p.handleMessage(note(60));
    p.handleMessage(control(7, 0));
    const start = block;
    for (let i = 0; i < 20; i++) assert.ok(play(p).every((v) => v === 0));
    p.handleMessage(control(7, 127, { time: (block * 128 + 40) / RATE }));
    const heard = play(p);
    const volume = p.activeNotes[0].cachedLeft;
    for (let i = 0; i < 128; i++) {
        const position = ((block - 1 - start) * 128 + i) % LOOP;
        const expected = i < 40 ? 0 : ((((position / LOOP) * 32768) | 0) * volume) >> 14;
        const got = heard[i] * 32768;
        assert.ok(Math.abs(got - expected) <= 2, `sample ${i}: ${got} instead of ${expected}`);
    }
}

{
    // A silent note that does not loop still ends with its sample.
    const { p } = processor();
    p.handleMessage(note(60, { looped: false }));
    p.handleMessage(control(7, 0));
    for (let i = 0; i < 20; i++) play(p);
    assert.equal(p.activeNotes.length, 0);
}

console.log("music-silent-notes: ok");