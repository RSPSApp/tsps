import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { clientNow, setClientClockSpeed } from "../common/utils/ClientClock";
import { REPLAY_FORMAT, Replay } from "../custom/replay/ReplayFile";

/** A file as the server writes it (server/plugins/agent/mcp/Replays.AgentMcp.js): one stream per player, in chunks. */
function file(streams: { at: number; start: boolean; data: string }[][][], header = {}): ArrayBuffer {
    const pack = (ticks: { at: number; start: boolean; data: string }[]) => gzipSync(Buffer.concat(ticks.flatMap((tick) => {
        const head = Buffer.alloc(9);
        head.writeUInt32BE(tick.at, 0);
        head[4] = tick.start ? 1 : 0;
        head.writeUInt32BE(tick.data.length, 5);
        return [head, Buffer.from(tick.data)];
    })));
    const content = gzipSync(Buffer.from("hello"));
    const packed = streams.map((chunks) => chunks.map(pack));
    const json = Buffer.from(JSON.stringify({
        format: REPLAY_FORMAT, name: "test", players: ["one", "two"], world: false, range: 32, tickMs: 600, ticks: 3, worldTick: 500,
        content: content.length, streams: packed.map((chunks) => chunks.map((chunk) => chunk.length)), ...header,
    }));
    const length = Buffer.alloc(4);
    length.writeUInt32BE(json.length);
    const all = Buffer.concat([length, json, content, ...packed.flat()]);
    return new Uint8Array(all).buffer;
}

async function main(): Promise<void> {
    const saved = file([
        [[{ at: 0, start: true, data: "a" }, { at: 1, start: false, data: "" }], [{ at: 2, start: false, data: "bc" }]],
        [[{ at: 1, start: true, data: "later" }]],
    ]);
    const replay = await Replay.read(saved);
    const text = (data: ArrayBuffer) => new TextDecoder().decode(data);
    assert.equal(replay.info.worldTick, 500);
    assert.equal(text(replay.content), "hello");
    assert.deepEqual((await replay.stream(0)).map((tick) => [tick.at, tick.start, text(tick.data)]), [[0, true, "a"], [1, false, ""], [2, false, "bc"]]);
    assert.deepEqual((await replay.stream(1)).map((tick) => [tick.at, text(tick.data)]), [[1, "later"]]);

    await assert.rejects(Replay.read(new TextEncoder().encode("not a replay at all").buffer), /not a replay file/);
    await assert.rejects(Replay.read(new ArrayBuffer(2)), /not a replay file/);
    await assert.rejects(Replay.read(saved.slice(0, -5)), /cut off/);
    await assert.rejects(Replay.read(file([], { format: REPLAY_FORMAT + 1 })), /another version/);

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
