import assert from "node:assert/strict";
import test, { mock } from "node:test";

import { RenderDataWorkerPool } from "../game/worker/RenderDataWorkerPool";

type Behaviour = { startsAfterMs?: number; failsAfterMs?: number };

/** A browser Worker as the `threads` library sees one: it says "init", then answers each call. */
class FakeWorker extends EventTarget {
    static behaviours: Behaviour[] = [];
    static made: FakeWorker[] = [];
    terminated = false;
    calls: string[] = [];

    constructor() {
        super();
        const { startsAfterMs, failsAfterMs } = FakeWorker.behaviours[FakeWorker.made.length] ?? { startsAfterMs: 1 };
        FakeWorker.made.push(this);
        if (startsAfterMs !== undefined) {
            setTimeout(() => this.say({ type: "init", exposed: { type: "module", methods: ["exportSpritesToZip", "setVars"] } }), startsAfterMs);
        }
        if (failsAfterMs !== undefined) setTimeout(() => this.dispatchEvent(new Event("error")), failsAfterMs);
    }

    private say(data: unknown): void {
        if (!this.terminated) this.dispatchEvent(Object.assign(new Event("message"), { data }));
    }

    postMessage(message: { type: string; uid: number; method: string }): void {
        if (message.type !== "run") return;
        this.calls.push(message.method);
        setImmediate(() => {
            this.say({ type: "running", uid: message.uid, resultType: "promise" });
            this.say({ type: "result", uid: message.uid, complete: true, payload: "done" });
        });
    }

    terminate(): void { this.terminated = true; }
}

(globalThis as any).Worker = FakeWorker;
(globalThis as any).crossOriginIsolated = true;

const flush = async () => { for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve)); };
const pass = async (ms: number) => {
    for (let left = ms; left > 0; left -= 500) {
        mock.timers.tick(Math.min(500, left));
        await flush();
    }
};

function setUp(t: { after(fn: () => void): void }, size: number, ...behaviours: Behaviour[]) {
    mock.timers.enable({ apis: ["setTimeout"] });
    const warn = mock.method(console, "warn", () => {});
    t.after(() => { mock.timers.reset(); warn.mock.restore(); });
    FakeWorker.behaviours = behaviours;
    FakeWorker.made = [];
    const pool = RenderDataWorkerPool.create(size);
    assert.equal(pool.size, size, "the fake browser shares memory between workers");
    return pool;
}

/** A task's result, or "waiting". */
const outcome = async (task: PromiseLike<unknown>) => {
    let result: unknown = "waiting";
    void Promise.resolve(task).then((value) => { result = value; }, (error) => { result = error; });
    // The pool puts a task off by one timer turn.
    await pass(10);
    return result;
};

test("a worker whose script takes 13 seconds still starts, and only once", async (t) => {
    const pool = setUp(t, 2, { startsAfterMs: 13_000 }, { startsAfterMs: 1 });
    const all = pool.setVars(new Int32Array(1));
    await pass(12_000);
    assert.equal(await outcome(all), "waiting");
    assert.equal(await outcome(pool.workers[1].init.then(() => "running")), "running");
    await pass(2_000);
    assert.equal(await outcome(all), undefined, "a call to every worker is answered");
    assert.equal(FakeWorker.made.length, 2);
    assert.equal(await outcome(pool.exportSprites()), "done", "the pool takes work");
    await pool.terminate();
    assert.ok(FakeWorker.made.every((worker) => worker.terminated));
});

test("a worker that fails or never answers is replaced, and the pool keeps working", async (t) => {
    const pool = setUp(t, 1, { failsAfterMs: 200 }, {}, { startsAfterMs: 1 });
    const task = pool.exportSprites();
    await pass(1_000);
    assert.equal(FakeWorker.made[0].terminated, true, "its script did not load");
    await pass(1_000);
    assert.equal(FakeWorker.made.length, 2, "a second start follows");
    await pass(125_000);
    assert.equal(FakeWorker.made[1].terminated, true, "it never answered");
    assert.equal(FakeWorker.made.length, 3);
    assert.equal(await outcome(task), "done", "the task waited for the worker that runs");
    assert.equal(await outcome(pool.exportSprites()), "done");
    await pool.terminate();
});

test("ending the pool ends a worker that is starting and stops the retries", async (t) => {
    const pool = setUp(t, 3, { startsAfterMs: 1 }, {}, { failsAfterMs: 100 });
    await pass(500);
    await pool.terminate();
    await flush();
    assert.deepEqual(FakeWorker.made.map((worker) => worker.terminated), [true, true, true]);
    await pass(120_000);
    assert.equal(FakeWorker.made.length, 3, "nothing starts after that");
});
