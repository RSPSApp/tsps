import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mat4, vec3 } from "gl-matrix";

import { ACTOR_FLATTENED, packFlattenedNpc } from "../game/scene/ActorFlatten";
import { WorldEntity } from "../game/worldview/WorldEntity";
import { isActorOverHull, updateWorldEntityOverlap } from "../game/worldview/WorldEntityOverlap";
import { WorldViewManager } from "../game/worldview/WorldViewManager";
import { packNpcActorData } from "../render/webgpu/actors/actorPacking";
import { NpcType } from "../rs/config/npctype/NpcType";
import { WorldEntityAnimator } from "../render/WorldEntityAnimator";
import { updateWorldEntityMotion } from "../render/render/worldEntityMotion";

// OSRS (WorldView.addWorldEntitiesToScene): another player's boat (draw mode 1) is drawn last, and
// flat when a player ashore, an NPC with options or a boat drawn before it is in the way. The
// player's own (2) and nobody's (0) never are, unless the config has opcode 28 and meets the boat
// the player is on. NPCs that may hide are flat under any boat drawn before them.
const NOBODY = 0, OTHER = 1, OWN = 2;
const SLOOP = 1, SHIP = 2, SHY_SHIP = 3;
const PIER_NPC = 10, KRAKEN = 11, GULL = 12;
const TILE = 128;
const types: Record<number, any> = {
    [SLOOP]: { boundsX: 0, boundsY: 0, boundsWidth: 3 * TILE, boundsHeight: 8 * TILE },
    [SHIP]: { boundsX: 0, boundsY: 0, boundsWidth: 6 * TILE, boundsHeight: 20 * TILE },
    [SHY_SHIP]: { boundsX: 0, boundsY: 0, boundsWidth: 6 * TILE, boundsHeight: 20 * TILE, flattenOnOwnBoatOverlap: true },
};
const npcTypes: Record<number, any> = {
    [PIER_NPC]: { actions: ["Talk-to"] },
    [KRAKEN]: { actions: [undefined, "Attack"], canHideForOverlap: true, overlapTintHsl: 39188 },
    [GULL]: { actions: [] },
};

type Boat = { id: number; mode: number; x: number; y: number; angle?: number; config?: number };
type Actor = { x: number; y: number; view?: number };
type Npc = Actor & { type: number; size?: number };

function scene(boats: Boat[], players: Actor[] = [], npcs: Npc[] = []) {
    const worlds = new WorldViewManager();
    for (const boat of boats) {
        worlds.createWorldView(boat.id, 8, 8, { configId: boat.config ?? SLOOP, overlayMapId: 5000 + boat.id } as any);
        const entity = worlds.getWorldEntity(boat.id)!;
        entity.setPosition({ x: boat.x * TILE, y: 0, z: boat.y * TILE, orientation: boat.angle ?? 0 });
        entity.drawMode = boat.mode;
    }
    const client: any = {
        worldViewManager: worlds,
        activeWorldEntityIds: boats.map((boat) => boat.id),
        worldEntityTypeLoader: { load: (id: number) => types[id] },
        npcTypeLoader: { load: (id: number) => npcTypes[id] },
        controlledPlayerServerId: 1,
        playerEcs: {
            getAllActiveIndices: () => players.keys(),
            getIndexForServerId: (id: number) => (id - 1 < players.length ? id - 1 : undefined),
            getWorldViewId: (i: number) => players[i].view ?? -1,
            getX: (i: number) => players[i].x * TILE, getY: (i: number) => players[i].y * TILE,
        },
        npcEcs: {
            forEachActive: (each: (id: number) => void) => npcs.forEach((_, i) => each(i)),
            isLinked: () => true,
            getWorldViewId: (i: number) => npcs[i].view ?? -1,
            getNpcTypeId: (i: number) => npcs[i].type,
            getWorldX: (i: number) => npcs[i].x * TILE, getWorldY: (i: number) => npcs[i].y * TILE,
            getSize: (i: number) => npcs[i].size ?? 1,
        },
    };
    updateWorldEntityOverlap(client);
    return { client, worlds, flat: boats.filter((boat) => worlds.isFlattened(boat.id)).map((boat) => boat.id) };
}
const flat = (...args: Parameters<typeof scene>) => scene(...args).flat;
const ME = { x: 100.5, y: 100.5 };

// Another player's boat, at a dock.
assert.deepEqual(flat([{ id: 1, mode: OTHER, x: 200, y: 200 }], [ME]), [], "nothing in the way");
assert.deepEqual(flat([{ id: 1, mode: OTHER, x: 101, y: 102 }], [ME]), [1], "over the player");
assert.deepEqual(flat([{ id: 1, mode: OTHER, x: 101, y: 102 }], [{ ...ME, view: 1 }]), [], "the player aboard is not under it");
assert.deepEqual(flat([{ id: 1, mode: OWN, x: 101, y: 102 }, { id: 2, mode: NOBODY, x: 101, y: 120 }], [ME, { x: 101.5, y: 120.5 }]), [],
    "your own boat and a ship that is nobody's stay whole");
assert.deepEqual(flat([{ id: 1, mode: OTHER, x: 50, y: 50 }], [ME], [{ type: PIER_NPC, x: 50.5, y: 50.5 }]), [1], "over an NPC with options");
assert.deepEqual(flat([{ id: 1, mode: OTHER, x: 50, y: 50 }], [ME], [{ type: GULL, x: 50.5, y: 50.5 }]), [], "an NPC without options doesn't count");

// Boat against boat: the one drawn first stays. Mode 1 boats draw last, in the server's order.
assert.deepEqual(flat([{ id: 1, mode: OTHER, x: 50, y: 50 }, { id: 2, mode: OWN, x: 52, y: 50 }]), [1], "against your own");
assert.deepEqual(flat([{ id: 1, mode: OTHER, x: 50, y: 50 }, { id: 2, mode: OTHER, x: 52, y: 50 }]), [2], "against another drawn before");
assert.deepEqual(flat([{ id: 1, mode: OTHER, x: 50, y: 50 }, { id: 2, mode: OTHER, x: 52, y: 50 }, { id: 3, mode: OTHER, x: 54.5, y: 50 }]), [2, 3],
    "a flat one still counts for the next");

// r243: a ship with config opcode 28 gives way to the boat you are on.
assert.deepEqual(flat([{ id: 1, mode: OWN, x: 50, y: 50 }, { id: 2, mode: NOBODY, x: 53, y: 50, config: SHY_SHIP }], [{ x: 9000, y: 9000, view: 1 }]), [2]);
assert.deepEqual(flat([{ id: 1, mode: OWN, x: 50, y: 50 }, { id: 2, mode: NOBODY, x: 53, y: 50, config: SHY_SHIP }], [ME]), [], "only while aboard");
assert.deepEqual(flat([{ id: 1, mode: OWN, x: 50, y: 50 }, { id: 2, mode: NOBODY, x: 53, y: 50, config: SHIP }], [{ x: 9000, y: 9000, view: 1 }]), []);

// The hull is turned with its heading: three tiles wide, eight long.
const turned = new WorldEntity(1);
turned.setPosition({ x: 50 * TILE, y: 0, z: 50 * TILE, orientation: 0 });
assert.ok(isActorOverHull(turned, types[SLOOP], 50 * TILE, 53.5 * TILE, 1));
assert.ok(!isActorOverHull(turned, types[SLOOP], 53.5 * TILE, 50 * TILE, 1));
turned.setPosition({ x: 50 * TILE, y: 0, z: 50 * TILE, orientation: 512 });
assert.ok(!isActorOverHull(turned, types[SLOOP], 50 * TILE, 53.5 * TILE, 1));
assert.ok(isActorOverHull(turned, types[SLOOP], 53.5 * TILE, 50 * TILE, 1));
turned.setPosition({ x: 50 * TILE, y: 0, z: 50 * TILE, orientation: 256 });
assert.ok(isActorOverHull(turned, types[SLOOP], 52.3 * TILE, 52.3 * TILE, 1), "north-east along the hull");
assert.ok(!isActorOverHull(turned, types[SLOOP], 47.7 * TILE, 52.3 * TILE, 1), "beside it");

// A kraken under a boat: flat under your own, not under another player's, which is drawn after it.
{
    const over = (mode: number) => scene([{ id: 1, mode, x: 50, y: 50 }], [], [{ type: KRAKEN, x: 50.5, y: 50.5 }]);
    assert.deepEqual([...over(OWN).worlds.flattenedNpcs], [0]);
    assert.deepEqual([...over(NOBODY).worlds.flattenedNpcs], [0]);
    assert.deepEqual([...over(OTHER).worlds.flattenedNpcs], []);
    const { client } = over(OWN);
    const data = new Uint16Array([1, 2, 3, 4, 0, 0x8000, 7, 8]);
    packFlattenedNpc(client, 0, data, 0);
    assert.equal(data[4], (39188 >> 10) | (((39188 >> 7) & 7) << 7) | ACTOR_FLATTENED);
    assert.equal(data[5], 0x8000 | (39188 & 127) | (127 << 7), "the full tint, other bits kept");
    assert.deepEqual([...data.slice(6)], [7, 8]);
    client.worldViewManager.flattenedNpcs.clear();
    const plain = new Uint16Array(8);
    packFlattenedNpc(client, 0, plain, 0);
    assert.deepEqual([...plain], [0, 0, 0, 0, 0, 0, 0, 0]);

    // The renderers pack it with the NPC: WebGPU's packer, and WebGL's batched and single draws.
    const packed = new Uint16Array(8);
    const place = { getWorldX: () => 64, getWorldY: () => 64, getLevel: () => 0, getRotation: () => 0, getServerId: () => 1,
        getSeqId: () => -1, getSeqDelay: () => 0, getMovementSeqId: () => -1, getNpcTypeId: () => KRAKEN,
        getColorOverride: () => ({ amount: 0, startCycle: 0, endCycle: 0 }) };
    packNpcActorData({ seqTypeLoader: { load: () => undefined }, npcEcs: place, worldViewManager: { flattenedNpcs: new Set([3]) },
        npcTypeLoader: { load: () => new NpcType(KRAKEN, { game: "oldschool", revision: 243 } as any) } } as any,
    { data: packed, alloc: () => 0 } as any, { getRenderBaseTileX: () => 0, getRenderBaseTileY: () => 0, getLocalTileSpan: () => 64,
        getTileRenderFlag: () => 0, isBridgeSurface: () => false } as any, 3);
    assert.equal(packed[4], data[4], "in the tint an NPC config has by default");
    assert.equal(readFileSync(new URL("../render/render/draw.ts", import.meta.url), "utf8").split("packFlattenedNpc(host.osrsClient").length - 1, 2);
}

// Both renderers place a deck with the animator: a flat boat is a hundredth of its height, 12 units up.
{
    const { client, worlds } = scene([{ id: 1, mode: OTHER, x: 101, y: 102, angle: 512 }], [ME]);
    const host: any = {
        worldEntityAnimator: new WorldEntityAnimator(undefined, undefined, undefined),
        worldEntityOverlays: new Map([[1, { configId: -1, regionX: 150, regionY: 150, sizeX: 8, sizeZ: 8 }]]),
        osrsClient: client,
    };
    const mastTop = () => {
        updateWorldEntityMotion(host);
        host.worldEntityAnimator.compose(mat4.create() as Float32Array);
        return vec3.transformMat4(vec3.create(), [1204, -5, 1204], host.worldEntityAnimator.getTransform(1));
    };
    const near = (point: vec3, expected: number[]) => expected.forEach((value, i) => assert.ok(Math.abs(point[i] - value) < 1e-3, `${point}`));
    near(mastTop(), [101, -5 * 0.01 - 12 / 128, 102]);
    worlds.getWorldEntity(1)!.flattened = false;
    near(mastTop(), [101, -5, 102]);
}
console.log("world entity overlap test passed");
