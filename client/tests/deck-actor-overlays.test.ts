import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import "./browser-self";
import { mat4 } from "gl-matrix";
import { actorOverlayPosition } from "../render/render/worldEntityMotion";

require.extensions[".glsl"] = (module, file) => { module.exports = readFileSync(file, "utf8"); };
for (const ext of [".png", ".jpg", ".webp"]) require.extensions[ext] = (module, file) => { module.exports = file; };
const { OverlayHost } = require("../render/webgpu/overlays/OverlayHost");

// An actor aboard a boat stands in the deck's own coordinates, far from where the deck is drawn.
// OSRS shows its head icons, health bar and hitsplats over the drawn actor.
const BOAT = 3000;
const DECK = { x: 9600, y: 9600 };
const SEA = { x: 3075, y: 2987 };
const placement = mat4.fromTranslation(mat4.create(), [SEA.x - DECK.x, 0, SEA.y - DECK.y]) as Float32Array;
const animator = { getMovement: (id: number) => (id === BOAT ? placement : undefined) };

let flattened = -1;
const worldViewManager = { isFlattened: (id: number) => id === flattened };
const placed: any = { worldEntityAnimator: animator, osrsClient: { worldViewManager } };
assert.deepEqual(actorOverlayPosition(placed, -1, 3200.5, 3201.5), { x: 3200.5, z: 3201.5 });
assert.equal(actorOverlayPosition(placed, 7, 1, 1), undefined, "a boat not placed yet");
assert.deepEqual(actorOverlayPosition(placed, BOAT, DECK.x, DECK.y), { x: SEA.x, z: SEA.y });
flattened = BOAT;
assert.equal(actorOverlayPosition(placed, BOAT, DECK.x, DECK.y), undefined, "nobody shows on a flattened boat");
flattened = -1;

// The WebGPU overlay host's frame: the local player and another, both aboard, each with a head icon,
// a hitsplat and a health bar.
const splats = { hitSplatCycles: [], hitSplatValues: [5], hitSplatTypes: [16], hitSplatTypes2: [-1], hitSplatValues2: [0] };
const bars: [number, number][] = [];
const host: any = Object.create(OverlayHost.prototype);
Object.assign(host, {
    renderer: { worldEntityAnimator: animator },
    hitsplatOutput: [], healthBarOutput: [], overheadTextOutput: [], overheadPrayerOutput: [],
    hitsplatPool: [], healthBarPool: [], overheadTextPool: [], overheadPrayerPool: [],
    actor2dStacks: new Map(),
    playerHitsplats: new Map([[1, splats], [2, splats]]), playerHealthBars: new Map(),
    npcHitsplats: new Map(), npcHealthBars: new Map(),
    getPlayerRawPlane: () => 1,
    getEffectiveControlledPlayerId: () => 1,
    getControlledPlayerEcsIndex: () => 0,
    shouldRenderPlayerIndex: () => true,
    resolvePlayerHitsplatOffset: () => 1, resolvePlayerLogicalHeightTiles: () => 1, resolvePlayerHeadIconOffset: () => 1,
    getHitsplatVisibility: (_state: unknown, slot: number) => (slot === 0 ? 0 : undefined),
    appendActorHealthBars: (...args: any[]) => bars.push([args[3], args[4]]),
});
Object.defineProperty(host, "osrsClient", { value: {
    controlledPlayerServerId: 1,
    clientPlugins: { playerHeadIcons: () => [], appendLocalPlayerOverheads() {} },
    worldViewManager,
    playerEcs: {
        size: () => 2, getIndexForServerId: (id: number) => id - 1, getServerIdForIndex: (i: number) => i + 1,
        getX: (i: number) => (DECK.x + i) * 128, getY: () => DECK.y * 128, getLevel: () => 1, getWorldViewId: () => BOAT,
        getHeadIconPk: () => 0, getHeadIconPrayer: () => -1, getOverheadChat: () => undefined,
        getDefaultHeightTiles: () => 1.5,
    },
    npcEcs: { forEachActive() {} },
} });
try {
    host.populateFrame(0, 20);
} catch {
    // The rest of the frame (ground items, markers) needs a whole renderer.
}
const at = (entries: any[]) => entries.map((entry) => [entry.worldX, entry.worldZ]);
const aboard = [[SEA.x, SEA.y], [SEA.x + 1, SEA.y]];
assert.deepEqual(at(host.overheadPrayerOutput), aboard, "head icons");
assert.deepEqual(at(host.hitsplatOutput), aboard, "hitsplats");
assert.deepEqual(bars, aboard, "health bars");

// OSRS queues an actor's chat before it asks whether the boat is flattened (Client.drawActorOverlays),
// so what is said aboard still shows over the flat boat; the rest does not.
const chat = { text: "Ahoy", color: 0, effect: 0, duration: 150, remaining: 150 };
const { playerEcs, npcEcs } = host.osrsClient;
playerEcs.getOverheadChat = (i: number) => (i === 1 ? chat : undefined);
Object.assign(npcEcs, {
    forEachActive: (visit: (id: number) => void) => visit(9),
    getOverheadText: () => chat, getX: () => 5 * 128, getY: () => 0, getMapId: () => (150 << 8) | 150, getWorldViewId: () => BOAT,
    getLevel: () => 1, getNpcTypeId: () => 1, getServerId: () => 9, getSize: () => 1,
});
Object.assign(host, {
    resolveNpcOverlayAnchor: () => ({ heightOffset: 1, height: 1 }), resolveNpcLogicalHeightTiles: () => 1,
});
const frame = () => {
    for (const list of [host.overheadPrayerOutput, host.hitsplatOutput, host.overheadTextOutput, bars]) list.length = 0;
    try { host.populateFrame(0, 20); } catch {}
    return [host.overheadTextOutput, host.overheadPrayerOutput, host.hitsplatOutput, bars].map((list: any[]) => list.length);
};
assert.deepEqual(frame(), [2, 2, 2, 2], "chat of a passenger and a crewmate, icons, hits and bars");
flattened = BOAT;
assert.deepEqual(frame(), [2, 0, 0, 0], "only the chat over a flat boat");
flattened = -1;
assert.deepEqual(frame(), [2, 2, 2, 2]);
console.log("deck actor overlays test passed");
