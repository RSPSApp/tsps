import assert from "node:assert/strict";
import fs from "node:fs";
import { byNpcMove, npcMove } from "../content/ActorMove";
import { ClientPluginManager } from "../game/plugins/ClientPluginManager";

require.extensions[".glsl"] = (module, file) => { module.exports = fs.readFileSync(file, "utf8"); };
for (const ext of [".png", ".jpg", ".webp"]) require.extensions[ext] = (module, file) => { module.exports = file; };
(globalThis as any).self = globalThis;
const { GfxManager } = require("../render/gfx/GfxManager");
const { shouldRenderServerNpc } = require("../render/webgpu/actors/actorPacking");
const { WebGPUActors } = require("../render/webgpu/actors/WebGPUActors");

// A deck with two players and three NPCs. A plugin moves the first of each two tiles to the side, for their models and for what is drawn on them.
const STILL = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], deck = new Float32Array(STILL), seat = [...STILL], feet = [...STILL];
deck[12] = 100;
seat[12] = 2;
feet[12] = 3;
const actors = (count: number) => {
    const all = Array.from({ length: count }, (_, i) => i);
    return { getX: () => 0, getY: () => 0, getMapId: () => 0, getWorldViewId: () => 7, getAllActiveIndices: () => all, forEachActive: (each: (index: number) => void) => all.forEach(each), getServerIdForIndex: (i: number) => i + 1, getServerId: (i: number) => i + 1, isActive: () => true, isLinked: () => true, getMapX: () => 0, getMapY: () => 0, getNpcTypeId: () => 1 };
};
const renderer: any = { osrsClient: { playerEcs: actors(2), npcEcs: { ...actors(4), getWorldViewId: (npc: number) => (npc === 3 ? -1 : 7) }, camera: { viewMatrix: STILL }, npcTypeLoader: { load: () => ({}) } }, worldEntityAnimator: { getTransform: () => deck, getMovement: () => deck } };

// The real list of graphics: one on each of them, on an NPC ashore (3), and one that only starts later.
const graphics = new GfxManager({
    osrsClient: renderer.osrsClient, playerRenderer: { getRenderPlayersForMap: () => [] },
    shouldRenderNpcFromMap: (map: any, npc: number) => shouldRenderServerNpc(renderer.osrsClient, map, npc),
});
for (const player of [0, 1]) graphics.spawnAttachedToPlayer(10 + player, player + 1, "ground", 0);
for (const npc of [0, 1, 2, 3]) graphics.spawnAttachedToNpc(20 + npc, npc + 1, "ground", 0);
graphics.spawnAttachedToNpc(30, 1, "ground", 0, false, 1e9);

const packed: Record<string, number> = {};
const drawn: [number, number][] = [];
let now: ArrayLike<number> = deck;
const uniforms = { getWorldEntityTransform: () => now, setWorldEntityTransform: (move: ArrayLike<number>) => { now = move; } };
const webgpu = Object.create(WebGPUActors.prototype);
Object.assign(webgpu, {
    renderer,
    packPlayers: (_state: any, _map: any, pids: number[]) => pids.forEach((pid) => { packed[`player ${pid}`] = now[12]; }),
    packNpc: (_state: any, _map: any, npc: number) => { packed[`npc ${npc}`] = now[12]; },
    pushInstanceGeometry: (_state: any, _map: any, inst: any) => { drawn.push([inst.spotId, now[12]]); },
    gfx: { manager: graphics },
});
const pack = () => {
    const state = { uniforms, npcByEcsId: new Map([0, 1, 2, 3].map((npc) => [npc, npc])), playerByPid: new Map([[0, 4], [1, 5]]) }, map = { mapX: 0, mapY: 0 };
    drawn.length = 0;
    webgpu.packDeckActors(state, map, 7, 0);
    webgpu.packMapAttachedGfx(state, map);
    webgpu.packDeckAttachedGfx(state, map);
    assert.equal(now, deck, "whoever comes next has the move of the deck again");
    return packed;
};
const groups = () => [...byNpcMove(renderer, [0, 1, 2], (row) => row)].map(([move, rows]) => [move[12], rows]);

const row = { owns: () => true, update: () => {}, at: (entity: number) => (entity === 7 ? { up: 5, over: 5, x: 0, z: 0, deckX: 0, deckY: 0 } : undefined), all: () => [] };
const manager = new ClientPluginManager();
renderer.osrsClient.clientPlugins = manager;
manager.add({ raisedDecks: row, actorTransform: (_host, { index }) => (index === 0 ? { body: seat, feet } : undefined) });
assert.deepEqual(pack(), { "player 0": 102, "player 1": 100, "npc 0": 102, "npc 1": 100, "npc 2": 100 });
assert.deepEqual([...drawn].sort((a, b) => a[0] - b[0]), [[10, 103], [11, 100], [20, 103], [21, 100], [22, 100], [23, 100]], "each graphic once, with its own actor, and not the one that starts later");
// WebGL draws the NPCs that have the same move together.
assert.deepEqual(groups(), [[102, [0]], [100, [1, 2]]]);
manager.replace([]);
assert.deepEqual(pack(), { "player 0": 100, "player 1": 100, "npc 0": 100, "npc 1": 100, "npc 2": 100 });
assert.deepEqual(groups(), [[100, [0, 1, 2]]]);
assert.deepEqual([...drawn].sort((a, b) => a[0] - b[0]), [[10, 100], [11, 100], [20, 100], [21, 100], [22, 100], [23, 100]], "ordinary decks keep attached effects and the shore effect is drawn only once");
assert.equal(npcMove(renderer, 0), deck);
console.log("deck actor moves: ok");
