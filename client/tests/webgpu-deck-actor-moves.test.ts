import assert from "node:assert/strict";
import fs from "node:fs";
import { byNpcMove, npcMove } from "../content/ActorMove";
import { addContentHooks } from "../content/Hooks";

require.extensions[".glsl"] = (module, file) => { module.exports = fs.readFileSync(file, "utf8"); };
for (const ext of [".png", ".jpg", ".webp"]) require.extensions[ext] = (module, file) => { module.exports = file; };
(globalThis as any).self = globalThis;
const { WebGPUActors } = require("../render/webgpu/actors/WebGPUActors");

// A deck with two players and three NPCs. A plugin moves the first of each two tiles to the side, for their models and for what is drawn on them.
const STILL = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], deck = new Float32Array(STILL), seat = [...STILL];
deck[12] = 100;
seat[12] = 2;
const actors = (count: number) => {
    const all = Array.from({ length: count }, (_, i) => i);
    return { getX: () => 0, getY: () => 0, getMapId: () => 0, getWorldViewId: () => 7, getAllActiveIndices: () => all, forEachActive: (each: (index: number) => void) => all.forEach(each), getServerIdForIndex: (i: number) => i };
};
const renderer: any = { osrsClient: { playerEcs: actors(2), npcEcs: actors(3), camera: { viewMatrix: STILL } }, worldEntityAnimator: { getTransform: () => deck, getMovement: () => deck } };

const packed: Record<string, number> = {};
let now: ArrayLike<number> = deck;
const uniforms = { getWorldEntityTransform: () => now, setWorldEntityTransform: (move: ArrayLike<number>) => { now = move; } };
const webgpu = Object.create(WebGPUActors.prototype);
Object.assign(webgpu, {
    renderer,
    packPlayers: (_state: any, _map: any, pids: number[]) => pids.forEach((pid) => { packed[`player ${pid}`] = now[12]; }),
    packNpc: (_state: any, _map: any, npc: number) => { packed[`npc ${npc}`] = now[12]; },
    pushInstanceGeometry: (_state: any, _map: any, inst: any) => { packed[inst.on] = now[12]; },
    gfx: { manager: { getAttachedNpcsForMap: () => [0, 1].map((ecsId) => ({ ecsId, inst: { on: `on npc ${ecsId}` } })), getAttachedPlayersForMap: () => [], getActorInstances: () => [] } },
});
const pack = () => {
    const state = { uniforms, npcByEcsId: new Map([[0, 0], [1, 1]]), playerByPid: new Map() };
    webgpu.packDeckActors(state, {}, 7, 0);
    webgpu.packMapAttachedGfx(state, {});
    assert.equal(now, deck, "whoever comes next has the move of the deck again");
    return packed;
};
const groups = () => [...byNpcMove(renderer, [0, 1, 2], (row) => row)].map(([move, rows]) => [move[12], rows]);

const release = addContentHooks({ transform: (_host, { index }) => (index === 0 ? { body: seat, feet: seat } : undefined) });
assert.deepEqual(pack(), { "player 0": 102, "player 1": 100, "npc 0": 102, "npc 1": 100, "npc 2": 100, "on npc 0": 102, "on npc 1": 100 });
// WebGL draws the NPCs that have the same move together.
assert.deepEqual(groups(), [[102, [0]], [100, [1, 2]]]);
release();
assert.deepEqual(pack(), { "player 0": 100, "player 1": 100, "npc 0": 100, "npc 1": 100, "npc 2": 100, "on npc 0": 100, "on npc 1": 100 });
assert.deepEqual(groups(), [[100, [0, 1, 2]]]);
assert.equal(npcMove(renderer, 0), deck);
console.log("deck actor moves: ok");
