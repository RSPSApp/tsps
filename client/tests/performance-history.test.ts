import assert from "node:assert/strict";
import {
    clearPerformanceHistory,
    consumeUncleanSession,
    markSessionClean,
    markSessionStart,
    readPerformanceHistory,
    resetPerformanceHistoryForTests,
    resetSessionMarkerCheckForTests,
    writePerformanceHistory,
} from "../game/performance/PerformanceHistory";

class MemoryStorage {
    private readonly values = new Map<string, string>();
    getItem(key: string): string | null { return this.values.get(key) ?? null; }
    setItem(key: string, value: string): void { this.values.set(key, String(value)); }
    removeItem(key: string): void { this.values.delete(key); }
    key(index: number): string | null { return [...this.values.keys()][index] ?? null; }
    get length(): number { return this.values.size; }
}

const local = new MemoryStorage();
const session = new MemoryStorage();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: local });
Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: session });

try {
    resetPerformanceHistoryForTests();
    assert.equal(consumeUncleanSession(), false, "a fresh tab has no unfinished session");

    markSessionStart();
    resetSessionMarkerCheckForTests();
    assert.equal(consumeUncleanSession(), true, "a marker with no clean exit is an unfinished session");
    assert.equal(consumeUncleanSession(), false, "the marker is consumed only once");

    markSessionStart();
    markSessionClean();
    resetSessionMarkerCheckForTests();
    assert.equal(consumeUncleanSession(), false, "a clean exit clears the marker");

    writePerformanceHistory({
        signature: "device-a", tier: "medium", probeMs: 2.5, updatedAt: 100, cleanSessions: 3,
    });
    assert.deepEqual(readPerformanceHistory("device-a"), {
        signature: "device-a", tier: "medium", probeMs: 2.5, updatedAt: 100, cleanSessions: 3,
    });
    clearPerformanceHistory("device-a");
    assert.equal(readPerformanceHistory("device-a"), undefined);
} finally {
    resetPerformanceHistoryForTests();
    delete (globalThis as any).localStorage;
    delete (globalThis as any).sessionStorage;
}

console.log("performance history: per-tab unfinished marker, one-shot consume and history persistence");
