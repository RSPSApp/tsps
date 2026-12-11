import assert from "node:assert/strict";
import {
    _setAutoCacheForTests,
    computePerformancePolicy,
    resetPerformancePolicyForTests,
    type PerformanceFacts,
} from "../game/performance/PerformancePolicy";
import { PerformanceConfig, PerformanceMode } from "../game/performance/PerformanceConfig";
import { resetSessionMarkerCheckForTests } from "../game/performance/PerformanceHistory";
import { ConfigManager } from "../runelite/client/config/ConfigManager";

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

const facts: PerformanceFacts = {
    handheld: false,
    ios: false,
    phone: false,
    coarsePointer: false,
    cores: 8,
    coresKnown: true,
    deviceMemoryGb: 8,
    signature: "auto-history-device",
};

try {
    resetPerformancePolicyForTests();
    _setAutoCacheForTests(facts.signature, "high", 1);
    const config = new ConfigManager();
    config.setConfigValue(PerformanceConfig, "mode", PerformanceMode.AUTO);

    const first = computePerformancePolicy(config, { facts, probe: true });
    assert.equal(first.preset, "high", "a cached probe result supplies the first Auto tier");
    assert.equal(first.sceneResolution, 1);

    // Simulate a reload in the same tab after the page was killed before pagehide.
    resetSessionMarkerCheckForTests();
    const afterCrash = computePerformancePolicy(config, { facts, probe: true });
    assert.equal(afterCrash.preset, "medium", "an unfinished session starts one tier lower");
    assert.equal(afterCrash.sceneResolution, 0.75);

    // The proven tier stays in history, so a later clean session is not permanently downgraded.
    const afterClean = computePerformancePolicy(config, { facts, probe: true });
    assert.equal(afterClean.preset, "high", "the cautious session is not written back as the new tier");
} finally {
    resetPerformancePolicyForTests();
    delete (globalThis as any).localStorage;
    delete (globalThis as any).sessionStorage;
}

console.log("performance auto history: cached tier, unclean one-step lowering and recovery");
