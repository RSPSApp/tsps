import { strict as assert } from "node:assert";
import { test } from "node:test";
import { PluginMessageEncoder } from "../network/serverConnection/connection/PluginMessageEncoder";
import { ChunkedPluginMessageAssembler, compressPluginMessage } from "../common/network/ChunkedPluginMessages";

test("only large messages use a worker, with cancellation and synchronous fallback", () => {
    const sent: any[] = [];
    const encoder = new PluginMessageEncoder(frame => sent.push(frame), assert.fail);
    const request = { session: "s1", type: "evaluate", text: "🌟".repeat(5000) };
    const original = globalThis.Worker;
    let worker: any;
    class FakeWorker {
        terminated = false;
        job: unknown;
        constructor() { worker = this; }
        postMessage(job: unknown) { this.job = job; }
        terminate() { this.terminated = true; }
    }
    try {
        globalThis.Worker = FakeWorker as any;
        encoder.encode({ type: "evaluate", session: "s1" });
        assert.equal(sent.pop().type, "evaluate");
        assert.equal(worker, undefined);
        encoder.encode(request);
        assert.equal(sent.length, 0);
        const frames = compressPluginMessage(worker.job);
        worker.onmessage({ data: { frames } });
        assert.deepEqual(new ChunkedPluginMessageAssembler().accept(sent.pop()), request);
        encoder.encode(request);
        const stale = worker.onmessage;
        encoder.close();
        assert.equal(worker.terminated, true);
        const next = { ...request, session: "s2" };
        encoder.encode(next);
        stale({ data: { frames } });
        assert.equal(sent.length, 0);
        worker.onerror();
        assert.deepEqual(new ChunkedPluginMessageAssembler().accept(sent.pop()), next);
        assert.equal(worker.terminated, true);
    } finally {
        encoder.close();
        globalThis.Worker = original;
    }
});
