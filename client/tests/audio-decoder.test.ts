import assert from "node:assert/strict";
import { AudioDecoder } from "../game/audio/AudioDecoder";
import { runAudioDecodeJob } from "../game/audio/AudioDecodeJob";
import { SoundEffectSystem } from "../game/audio/SoundEffectSystem";
import { SoundEffectLoader } from "../rs/audio/SoundEffectLoader";
import { multiplyAsLong } from "../rs/audio/legacy/Instrument";
import { VorbisSample, initVorbisSetup, resetSetup } from "../rs/audio/vorbis";
import { CacheSystem } from "../rs/cache/CacheSystem";
import { IndexType } from "../rs/cache/IndexType";

const { loadCache, loadCacheInfos, loadCacheList } = require("../scripts/cache/load-util");

/** A worker that runs its jobs in this thread, on copies, as a real one does. */
class FakeWorker {
    onmessage?: (event: any) => void;
    onerror?: (event: any) => void;
    jobs = 0;
    postMessage(message: any): void {
        this.jobs++;
        const { id, job } = structuredClone(message);
        void runAudioDecodeJob(job).then(
            (raw) => this.onmessage?.({ data: { id, raw } }),
            (error) => this.onmessage?.({ data: { id, error: error.message } }),
        );
    }
    terminate(): void {}
}

async function main(): Promise<void> {
    // The filter's fixed-point product, against 64-bit integers.
    const ints = [0, 1, -1, 32767, -32768, 65535, 65536, -65536, -65537, 2147483647, -2147483648, 123456789, -987654321];
    for (const a of ints) for (const b of ints) {
        assert.equal(multiplyAsLong(a, b) + 0, Number((BigInt(a) * BigInt(b)) >> 16n), `${a} * ${b} >> 16`);
    }

    const info = loadCacheList(loadCacheInfos()).latest;
    const cache = CacheSystem.fromFiles(info, loadCache(info).files);
    const direct = new SoundEffectLoader(info, cache);

    const worker = new FakeWorker();
    const decoder = new AudioDecoder(() => worker as any);
    // Node has no Worker: `available` turns true once the injected one is running.
    const music: any = cache.getIndex(IndexType.DAT2.musicSamples);
    const bytes = (group: number, file: number) => {
        const { data } = music.getFile(group, file);
        return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    };
    const groups = (Array.from(music.getArchiveIds()) as number[]).filter((id) => id > 0).slice(0, 3);
    const setup = bytes(0, 0);
    initVorbisSetup(setup);
    const samples = groups.map((id) => bytes(id, music.getFileIds(id)[0]));
    const expected = samples.map((data) => new VorbisSample(data).toRawSound());
    resetSetup();

    assert.equal(decoder.needsMusicSetup(cache), true);
    const decoded = await Promise.all(samples.map((data, i) => decoder.decodeMusic(cache, data, i === 0 ? setup : undefined)));
    assert.deepEqual(decoded, expected, "music samples decode the same on the worker, interleaved");
    assert.equal(decoder.needsMusicSetup(cache), false, "the setup goes once per cache");
    assert.equal(decoder.needsMusicSetup({}), true, "another cache sends its own");
    assert.equal(decoder.available, true);

    const loader = new SoundEffectLoader(info, cache, decoder);
    assert.equal(loader.decodesOffThread, true);
    for (const [id, trim] of [[2393, true], [2393, false], [12819, true]] as const) {
        const before = worker.jobs;
        assert.deepEqual(await loader.loadWithRetry(id, trim), direct.load(id, trim), `sound ${id}, trim ${trim}`);
        assert.equal(worker.jobs, before + 1, "decoded by the worker");
    }

    // The system never decodes in the frame that first needs a sound, and plays it once it lands.
    loader.load = () => assert.fail("a frame decoded a sound itself");
    const system: any = new SoundEffectSystem(loader);
    system.ensureContext = () => ({ state: "running", currentTime: 0 });
    const plays: number[] = [];
    system.startOneShot = (sound: any) => plays.push(sound.channelData.length);
    system.playSoundEffect(2393);
    assert.deepEqual(plays, []);
    const settle = () => new Promise((resolve) => setTimeout(resolve, 100));
    await settle();
    assert.deepEqual(plays, [direct.load(2393)!.samples.length]);
    system.playSoundEffect(2393);
    assert.equal(plays.length, 2, "the next one plays at once");

    const jobs = worker.jobs;
    for (let frame = 0; frame < 5; frame++) assert.equal(system.ambientSound(7700), undefined);
    assert.equal(worker.jobs, jobs, "the request goes out after the frame");
    await settle();
    assert.equal(worker.jobs, jobs + 1, "an ambient sound waiting to decode is asked for once");
    assert.ok(system.ambientSound(7700));

    // An overlay due before it is decoded keeps its pick.
    const started: number[] = [];
    const source = () => ({ connect() {}, disconnect() {}, addEventListener() {}, start() { started.push(1); } });
    const ctx: any = { createBufferSource: source, createBuffer: () => ({ copyToChannel() {} }) };
    const active: any = { currentSoundIndex: -1, gainNode: {} };
    const instance: any = { soundIds: [2394, 2395, 2396, 2397], changeTicksMin: 1, changeTicksMax: 2 };
    system.playOverlaySound("a", active, instance, ctx, 0);
    const pick = active.waitingSoundIndex;
    assert.ok(pick >= 0);
    for (let frame = 0; frame < 10; frame++) system.playOverlaySound("a", active, instance, ctx, 0);
    assert.equal(active.waitingSoundIndex, pick);
    await settle();
    system.playOverlaySound("a", active, instance, ctx, 0);
    assert.equal(active.currentSoundIndex, pick);
    assert.equal(active.waitingSoundIndex, undefined);
    assert.equal(started.length, 1);

    // A worker that dies leaves its jobs to this thread, the music setup with them.
    const dead: any = { postMessage() {}, terminate() {} };
    const fallback = new AudioDecoder(() => dead);
    resetSetup();
    const owed = [fallback.decodeMusic(cache, samples[0], setup), fallback.decodeMusic(cache, samples[1])];
    dead.onerror({});
    assert.deepEqual(await Promise.all(owed), expected.slice(0, 2));
    assert.equal(fallback.available, false, "callers decode for themselves from here");
    console.log("Audio decoder tests passed");
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
