import assert from "node:assert/strict";

const { SoundEffectSystem } = require("../game/audio/SoundEffectSystem");

/**
 * Ambient sounds are updated every frame, but their gain is rescheduled only when the volume they
 * fade toward changes. Each reschedule cancels the param's timeline, reads its live value and
 * queues a ramp of several steps, which cost 4-7% of the main thread at Varrock while the volume
 * was standing still, and it restarted a fade every frame so the fade never followed its curve.
 */

/** An AudioParam that keeps a timeline of set and ramp events and evaluates it at ctx time. */
class FakeParam {
    calls = 0;
    private events: { kind: "set" | "ramp"; value: number; time: number }[] = [];
    private base = 0;
    constructor(private readonly ctx: FakeContext) {}
    get value(): number {
        this.calls++;
        return this.at(this.ctx.currentTime);
    }
    set value(v: number) {
        this.events = [];
        this.base = v;
    }
    at(t: number): number {
        let value = this.base, time = -Infinity;
        for (const e of this.events) {
            if (e.time > t) {
                if (e.kind === "ramp" && time > -Infinity) {
                    return value + (e.value - value) * ((t - time) / (e.time - time));
                }
                return value;
            }
            value = e.value;
            time = e.time;
        }
        return value;
    }
    cancelScheduledValues(t: number): void {
        this.calls++;
        this.base = this.at(t);
        this.events = this.events.filter((e) => e.time < t);
    }
    setValueAtTime(value: number, time: number): void {
        this.calls++;
        this.events.push({ kind: "set", value, time });
        this.events.sort((a, b) => a.time - b.time);
    }
    linearRampToValueAtTime(value: number, time: number): void {
        this.calls++;
        this.events.push({ kind: "ramp", value, time });
        this.events.sort((a, b) => a.time - b.time);
    }
}

class FakeContext {
    currentTime = 0;
    state = "running";
    destination = {};
    gains: FakeParam[] = [];
    createGain() {
        const gain = new FakeParam(this);
        this.gains.push(gain);
        return { gain, connect() {}, disconnect() {} };
    }
    resume() {
        return Promise.resolve();
    }
}

function setup() {
    (globalThis as any).window ??= {};
    const ctx = new FakeContext();
    const loader = { available: () => true, load: () => undefined };
    const system = new SoundEffectSystem(loader);
    (system as any).context = ctx;
    (system as any).gainNode = ctx.createGain();
    (system as any).ambientGainNode = ctx.createGain();
    system.updateListenerPosition(64, 64, 0);
    return { ctx, system };
}

function emitter(overrides: Record<string, unknown> = {}) {
    return {
        locId: 1, soundId: -1, x: 64 + 128 * 4, y: 64, z: 0, maxDistance: 8, minDistance: 0,
        sizeX: 1, sizeY: 1, orientation: 0, changeTicksMin: 0, changeTicksMax: 0,
        fadeInDurationMs: 300, fadeOutDurationMs: 300, ...overrides,
    };
}

/** Run frames 16 ms apart; returns the param calls each frame made. */
function frames(ctx: FakeContext, system: any, gain: () => FakeParam, count: number, instances: () => any[]) {
    const perFrame: number[] = [];
    for (let i = 0; i < count; i++) {
        ctx.currentTime += 0.016;
        const before = gain()?.calls ?? 0;
        system.updateAmbientSounds(instances());
        perFrame.push((gain()?.calls ?? 0) - before);
    }
    return perFrame;
}

const soundGain = (ctx: FakeContext) => () => ctx.gains[2];
const volumeAt = (system: any, instance: any) => (system as any).computeAmbientVolume(instance);

// A standing listener: the fade-in is scheduled once and then left alone.
{
    const { ctx, system } = setup();
    const instance = emitter();
    const target = volumeAt(system, instance);
    assert.ok(target > 0.1 && target < 1, `the emitter is in range at part volume (${target})`);
    const gain = soundGain(ctx);
    const perFrame = frames(ctx, system, gain, 60, () => [instance]);
    assert.ok(perFrame[0] > 0, "the first frame schedules the fade-in");
    assert.deepEqual(perFrame.slice(1), new Array(59).fill(0),
        "later frames with the same volume do not touch the gain");
    assert.ok(Math.abs(gain().at(ctx.currentTime) - target) < 1e-6, "the gain reaches the volume");
}

// The fade-in follows its curve: mid-fade it is where an uninterrupted ramp would be.
{
    const { ctx, system } = setup();
    const instance = emitter();
    const target = volumeAt(system, instance);
    const gain = soundGain(ctx);
    frames(ctx, system, gain, 1, () => [instance]);
    const start = ctx.currentTime;
    const expectedMid = gain().at(start + 0.1);
    frames(ctx, system, gain, 6, () => [instance]);
    ctx.currentTime = start + 0.1;
    assert.ok(Math.abs(gain().at(ctx.currentTime) - expectedMid) < 1e-6,
        `mid-fade the gain is on the first ramp (${gain().at(ctx.currentTime)} vs ${expectedMid})`);
    assert.ok(expectedMid > 0 && expectedMid < target, "the check is taken mid-fade");
}

// A moving listener changes the volume, and each change is scheduled.
{
    const { ctx, system } = setup();
    const instance = emitter();
    const gain = soundGain(ctx);
    frames(ctx, system, gain, 40, () => [instance]);
    system.updateListenerPosition(64 + 128 * 3, 64, 0);
    const target = volumeAt(system, instance);
    const perFrame = frames(ctx, system, gain, 40, () => [instance]);
    assert.ok(perFrame[0] > 0, "the new volume is scheduled");
    assert.deepEqual(perFrame.slice(1), new Array(39).fill(0), "and then left alone");
    assert.ok(Math.abs(gain().at(ctx.currentTime) - target) < 1e-6, "the gain reaches the new volume");
}

// Another plane fades the sound out; back on the plane it fades in again.
{
    const { ctx, system } = setup();
    const instance = emitter();
    const target = volumeAt(system, instance);
    const gain = soundGain(ctx);
    frames(ctx, system, gain, 40, () => [instance]);
    system.updateListenerPosition(64, 64, 1);
    const away = frames(ctx, system, gain, 20, () => [instance]);
    assert.ok(away[0] > 0 && away.slice(1).every((n) => n === 0), "the fade-out is scheduled once");
    assert.ok(gain().at(ctx.currentTime) < 1e-6, "silent on another plane");
    system.updateListenerPosition(64, 64, 0);
    frames(ctx, system, gain, 40, () => [instance]);
    assert.ok(Math.abs(gain().at(ctx.currentTime) - target) < 1e-6, "audible again on its plane");
}

// An emitter that goes away fades out and stops; one that comes back fades in.
{
    const { ctx, system } = setup();
    const instance = emitter();
    const target = volumeAt(system, instance);
    const gain = soundGain(ctx);
    frames(ctx, system, gain, 40, () => [instance]);
    frames(ctx, system, gain, 3, () => []);
    assert.ok(gain().at(ctx.currentTime) < target, "fading out");
    frames(ctx, system, gain, 40, () => [instance]);
    assert.ok(Math.abs(gain().at(ctx.currentTime) - target) < 1e-6,
        "an emitter back before it stopped fades in again");
    frames(ctx, system, gain, 30, () => []);
    assert.equal((system as any).ambientSounds.size, 0, "one gone long enough is stopped");
}

// A changed sound set still fades to silence, swaps, and fades back in.
{
    const { ctx, system } = setup();
    const instance = emitter({ soundIds: [5, 6] });
    const target = volumeAt(system, instance);
    const gain = soundGain(ctx);
    frames(ctx, system, gain, 40, () => [instance]);
    const swapped = { ...instance, soundIds: [7, 8] };
    frames(ctx, system, gain, 40, () => [swapped]);
    const active = [...(system as any).ambientSounds.values()][0];
    assert.equal(active.swapPending, false, "the swap finished");
    assert.equal(active.soundKey, "-1|7,8", "to the new sound set");
    frames(ctx, system, gain, 40, () => [swapped]);
    assert.ok(Math.abs(gain().at(ctx.currentTime) - target) < 1e-6, "and fades back in");
}

// The collector reuses its instance objects: a slot that now holds another emitter gets that
// emitter's key, and the one it held before fades out.
{
    const { ctx, system } = setup();
    const slot = emitter();
    const gain = soundGain(ctx);
    frames(ctx, system, gain, 5, () => [slot]);
    const before = [...(system as any).ambientSounds.keys()];
    assert.deepEqual(before, ["1_576_64_0"]);
    for (const [field, value, key] of [
        ["x", 64 + 128 * 5, "1_704_64_0"], ["y", 64 + 128, "1_704_192_0"],
        ["z", 128, "1_704_192_128"], ["locId", 2, "2_704_192_128"],
    ] as const) {
        (slot as any)[field] = value;
        frames(ctx, system, gain, 1, () => [slot]);
        const active = (system as any).ambientSounds;
        assert.ok(active.has(key), `a changed ${field} keys the emitter as ${key}`);
        assert.equal([...active.entries()].filter(([k, a]: any) => k !== key && !a.fadeOutActive).length, 0,
            `the emitter the slot held before ${field} changed is fading out`);
    }
}

console.log("Ambient gain ramp tests passed");
