import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { ConfigManager } from "../runelite/client/config/ConfigManager";
import * as displayFps from "../game/performance/DisplayFps";
import { PerformanceConfig } from "../game/performance/PerformanceConfig";
import { Opcodes } from "../rs/cs2/Opcodes";
import { createHandlerMap } from "../rs/cs2/handlers";

/**
 * The frame-rate readout is off on a fresh profile, as in the native client (its display-FPS
 * preference starts false) and in RuneLite (the FPS plugin is off by default). It used to be
 * always on, with no way to turn it off. `::displayfps` and the Display FPS setting switch it.
 */
// The readout starts hidden and follows the setting.
const container = readFileSync(new URL("../game/GameContainer.tsx", import.meta.url), "utf8");
assert.match(container, /<div ref=\{fpsCounterRef\} className="fps-counter content-text" hidden \/>/);
assert.match(container, /const shown = isDisplayFpsOn\(osrsClient\.runeLite\.configManager\);/);

const values = new Map<string, string>();
const storage: any = {
    getItem: (k: string) => values.get(k) ?? null,
    setItem: (k: string, v: string) => void values.set(k, v),
    removeItem: (k: string) => void values.delete(k),
    key: (i: number) => [...values.keys()][i] ?? null,
    get length() { return values.size; },
};
const configManager = new ConfigManager(undefined, storage);
const fps = displayFps as any;

assert.equal(fps.isDisplayFpsOn(configManager), false, "a fresh profile shows no FPS readout");

assert.equal(fps.toggleDisplayFps(configManager), true);
assert.equal(fps.isDisplayFpsOn(configManager), true);
assert.equal(new ConfigManager(undefined, storage).getConfig(PerformanceConfig).displayFps(), true, "the choice is kept");
assert.equal(fps.toggleDisplayFps(configManager), false);

// ::displayfps reaches the client's toggle.
{
    let toggled = 0;
    const osrsClient: any = { toggleDisplayFps: () => toggled++ };
    const handlers = createHandlerMap();
    const ctx: any = {
        stringStack: ["DisplayFPS"], stringStackSize: 1, intStack: [], intStackSize: 0,
        widgetManager: { osrsClient },
        popString() { return this.stringStack[--this.stringStackSize]; },
    };
    try { handlers.get(Opcodes.DOCHEAT)!(ctx, 0, null as any); } catch { /* sending needs a connection */ }
    assert.equal(toggled, 1);
}

console.log("display-fps-default: ok");
