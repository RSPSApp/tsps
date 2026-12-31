import assert from "node:assert/strict";
import { gzipSync, zstdCompressSync } from "node:zlib";
import { clientNow, setClientClockSpeed } from "../common/utils/ClientClock";
import { OVERVIEW, REPLAY_FORMAT, Replay } from "../replay/ReplayFile";

type Tick = { at: number; start: boolean; data: string };

function entry(tick: Tick, place?: number): Buffer {
    const head = Buffer.alloc(9);
    head.writeUInt32BE(tick.at, 0);
    head[4] = tick.start ? 1 : 0;
    head.writeUInt32BE(tick.data.length, 5);
    const stream = Buffer.alloc(place === undefined ? 0 : 2);
    if (place !== undefined) stream.writeUInt16BE(place);
    return Buffer.concat([stream, head, Buffer.from(tick.data)]);
}

const INFO = { name: "test", players: ["one", "two"], world: false, range: 32, tickMs: 600, ticks: 3, worldTick: 500, recordedAt: "now" } as const;
const content = gzipSync(Buffer.from("hello"));

function file(header: object, parts: Buffer[]): ArrayBuffer {
    const json = Buffer.from(JSON.stringify({ ...INFO, content: content.length, ...header }));
    const length = Buffer.alloc(4);
    length.writeUInt32BE(json.length);
    return new Uint8Array(Buffer.concat([length, json, content, ...parts])).buffer;
}

/** As the server writes it (server/plugins/agent/mcp/Replays.AgentMcp.js): everyone together, in blocks. */
const block = (...entries: [number, Tick][]) => zstdCompressSync(Buffer.concat(entries.map(([place, tick]) => entry(tick, place))));
const blocksFile = (blocks: Buffer[], header = {}) => file({ format: REPLAY_FORMAT, blocks: blocks.map(({ length }) => length), ...header }, blocks);

/** The first format: every stream apart, in chunks. */
function streamsFile(streams: Tick[][][], header = {}): ArrayBuffer {
    const packed = streams.map((chunks) => chunks.map((ticks) => gzipSync(Buffer.concat(ticks.map((tick) => entry(tick))))));
    return file({ format: 1, streams: packed.map((chunks) => chunks.map(({ length }) => length)), ...header }, packed.flat());
}

const text = (data: ArrayBuffer) => new TextDecoder().decode(data);
const ticksOf = async (replay: Replay, place: number) => (await replay.stream(place)).map((tick) => [tick.at, tick.start, text(tick.data)]);

async function main(): Promise<void> {
    const a = { at: 0, start: true, data: "a" }, b = { at: 1, start: false, data: "" }, c = { at: 2, start: false, data: "bc" };
    const later = { at: 1, start: true, data: "later" }, area = { at: 0, start: true, data: "area" };
    const saved = blocksFile([block([OVERVIEW, area], [0, a], [0, b], [1, later]), block([0, c])], { overview: true, present: [[0, 3], [1, 2]] });
    const old = streamsFile([[[a, b], [c]], [[later]], [[area]]], { overview: true });
    for (const replay of [await Replay.read(saved), await Replay.read(old)]) {
        assert.equal(replay.info.worldTick, 500);
        assert.equal(replay.live, false);
        assert.equal(text(replay.content), "hello");
        assert.deepEqual(await ticksOf(replay, 0), [[0, true, "a"], [1, false, ""], [2, false, "bc"]]);
        assert.deepEqual(await ticksOf(replay, 1), [[1, true, "later"]]);
        assert.deepEqual(await ticksOf(replay, replay.overview!), [[0, true, "area"]]);
        assert.deepEqual(await Promise.all([0, 1, 2].map((tick) => replay.present(1, tick))), [false, true, false]);
    }

    const event = (id: number, at: number) => ({ id, at, text: `event ${id}`, by: "agent" as const });
    const marked = await Replay.read(blocksFile([block([0, a])], { events: [event(1, 2), event(2, 0)] }));
    assert.deepEqual(marked.info.events?.map(({ id }) => id), [2, 1], "events by time");
    assert.equal(marked.onServer, false, "a file's events are read only");

    // A recording under way: a stream that is being watched grows, also from a block that begins before what is new; then its file ends it.
    const base64 = (data: Buffer) => data.toString("base64");
    const tick = (at: number) => ({ at, start: at === 0, data: String(at) });
    const live = await Replay.readLive({ info: { ...INFO, format: REPLAY_FORMAT, players: ["one"], ticks: 2 }, content: base64(content), blocks: [base64(block([0, tick(0)], [0, tick(1)]))] });
    assert.equal(live.live, true);
    const watched = await live.stream(0);
    live.append({ info: { ...INFO, format: REPLAY_FORMAT, ticks: 4 }, blocks: [base64(block([0, tick(1)], [0, tick(2)], [0, tick(3)], [1, { ...tick(3), start: true }]))] });
    assert.deepEqual(watched.map(({ at }) => at), [0, 1, 2, 3]);
    assert.deepEqual([live.info.ticks, live.info.players.length], [4, 2]);
    assert.deepEqual((await live.stream(1)).map(({ at }) => at), [3], "who came later");
    live.finish(blocksFile([block([0, tick(0)], [0, tick(1)], [0, tick(2)]), block([0, tick(3)], [1, { ...tick(3), start: true }], [0, tick(4)]), block([0, tick(5)])], { ticks: 6 }));
    assert.equal(live.live, false);
    assert.deepEqual(watched.map(({ at }) => at), [0, 1, 2, 3, 4, 5]);

    await assert.rejects(Replay.read(new TextEncoder().encode("not a replay at all").buffer), /not a replay file/);
    await assert.rejects(Replay.read(new ArrayBuffer(2)), /not a replay file/);
    await assert.rejects(Replay.read(saved.slice(0, -5)), /cut off/);
    await assert.rejects(Replay.read(blocksFile([], { format: REPLAY_FORMAT + 1 })), /another version/);

    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    assert.ok(Math.abs(clientNow() - performance.now()) < 5, "real time until a speed is set");
    setClientClockSpeed(0);
    const stopped = clientNow();
    await wait(30);
    assert.equal(clientNow(), stopped);
    setClientClockSpeed(4);
    const [clock, real] = [clientNow(), performance.now()];
    assert.ok(clock - stopped < 20, "goes on from where it stood");
    await wait(50);
    assert.ok(Math.abs((clientNow() - clock) - (performance.now() - real) * 4) < 8);
}

main().then(() => console.log("replay-file: ok"), (error) => { console.error(error); process.exit(1); });
