/**
 * The native client stands an actor on the highest ground under its footprint
 * (getMinTileHeightInRadius): its centre, the four points half the footprint out on each
 * diagonal, and every tile corner inside that square. A player's footprint is 0.4 of a tile.
 * On a slope the actor therefore stands on the high side, clear of the ground under its
 * centre. Actors here stood on the ground under their centre.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { NpcEcs } from "../game/ecs/NpcEcs";
import { PlayerEcs } from "../game/ecs/PlayerEcs";
import {
    PLAYER_FOOTPRINT, footprintHalf, npcFootprint, packFadeAndFootprint, playerFootprint,
} from "../game/scene/ActorFootprint";
import { sampleActorHeightForWorldTile, sampleActorStandingHeightForWorldTile } from "../game/scene/BridgeHeightSampler";
import { HEIGHT_MAP_LAYERS, TILE_SURFACE_PLAIN } from "../game/scene/TileSurface";
import { RENDER_CONSTANTS } from "../render/render/constants";
import { createActorShaderModule } from "../render/webgpu/shaders/actor.wgsl";

/** A map of plain tiles; `heights` gives a corner's height in units (positive up). */
function mapOf(size: number, heights: (x: number, y: number) => number) {
    const data = new Int16Array(HEIGHT_MAP_LAYERS * size * size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        data[y * size + x] = heights(x, y) / 8;
        data[4 * size * size + y * size + x] = TILE_SURFACE_PLAIN;
    }
    const map = { mapX: 0, mapY: 0, heightMapSize: size, borderSize: 0, heightMapData: data, getLocalTileSpan: () => size - 1 };
    return { getMapForWorldTile: () => map } as any;
}
const up = (sample: { height: number }) => Math.round(-sample.height * 128 * 100) / 100;

assert.equal(PLAYER_FOOTPRINT, 51);
assert.equal(PLAYER_FOOTPRINT, RENDER_CONSTANTS.PLAYER_FOOTPRINT_RADIUS, "the overhead anchors use the same footprint");

// --- North of Edgeville, 3087,3515: the south-east corner is 144 units above the other three.
{
    const maps = mapOf(8, (x, y) => (x === 3 && y === 2 ? 536 : 392));
    const centre = sampleActorHeightForWorldTile(maps, 2.5, 2.5, 0);
    assert.equal(up(centre), 464, "the ground under the centre");
    const standing = sampleActorStandingHeightForWorldTile(maps, 2.5, 2.5, 0, PLAYER_FOOTPRINT);
    // 25 units toward the high corner the diagonal has risen to 392 + 144 * (64 + 25) / 128.
    assert.equal(up(standing), 492.13, "a player stands 28 units above it, on the high side of its footprint");
    assert.equal(up(sampleActorStandingHeightForWorldTile(maps, 2.5, 2.5, 0, 0)), 464, "no footprint: the centre");
    assert.equal(standing.plane, centre.plane);
}

// --- On flat ground and on an even slope along one axis.
{
    const flat = mapOf(8, () => 240);
    assert.equal(up(sampleActorStandingHeightForWorldTile(flat, 3.5, 3.5, 0, PLAYER_FOOTPRINT)), 240);
    const slope = mapOf(8, (x) => x * 64);
    // The centre of tile 3 is at 224; the footprint's high edge is 25 units further up the slope.
    assert.equal(up(sampleActorStandingHeightForWorldTile(slope, 3.5, 3.5, 0, PLAYER_FOOTPRINT)), 236.5);
    // While walking down or up it the high edge leads by the same amount.
    assert.equal(up(sampleActorStandingHeightForWorldTile(slope, 3.25, 3.5, 0, PLAYER_FOOTPRINT)), 220.5);
}

// --- A large footprint also takes the tile corners inside it: a peak the four diagonal points
// miss still lifts the actor.
{
    const peak = mapOf(12, (x, y) => (x === 5 && y === 5 ? 400 : 0));
    // A 3x3 NPC with its centre at 5.5,5.5, footprint 153.
    const footprint = Math.floor(0.4 * 3 * 128);
    assert.equal(footprint, 153);
    assert.equal(up(sampleActorHeightForWorldTile(peak, 5.5, 5.5, 0)), 0, "under the centre: the foot of the peak");
    assert.equal(up(sampleActorStandingHeightForWorldTile(peak, 5.5, 5.5, 0, footprint)), 400, "the corner at 5,5 is inside");
    assert.equal(up(sampleActorStandingHeightForWorldTile(peak, 6.5, 6.5, 0, footprint)), 0, "out of reach");
}

// --- What the shaders are given: half the footprint beside the fade.
assert.equal(footprintHalf(51), 25);
assert.equal(footprintHalf(0), 0);
assert.equal(footprintHalf(-5), 0);
assert.equal(footprintHalf(4000), 255, "eight bits");
assert.equal(packFadeAndFootprint(200, 51), 200 | (25 << 8));
assert.equal(packFadeAndFootprint(0, 0), 0);

// --- Which footprint: none during an exact move, the NPC's own otherwise.
{
    const players = new PlayerEcs();
    const i = players.allocatePlayer(1);
    assert.equal(playerFootprint(players, i), PLAYER_FOOTPRINT);
    assert.equal(playerFootprint({ isForcedMovementActive: () => true, getClientCycle: () => 0 }, 0), 0);

    const npcs = new NpcEcs();
    const npc = npcs.createNpc(50, 53, 7, 3, 320, 320, 0, 0, 2, 2, 32);
    assert.equal(npcFootprint(npcs, { load: () => ({ footprintSize: 90 }) }, npc), 90, "from its config");
    assert.equal(npcFootprint(npcs, undefined, npc), 153, "0.4 of its size");
    assert.equal(npcFootprint(npcs, { load: () => { throw new Error("not loaded"); } }, npc), 153);
    assert.equal(npcFootprint({ isExactMoveActive: () => true, getNpcTypeId: () => 7, getSize: () => 3 }, undefined, npc), 0);
}

// --- The shaders take it from the high byte of the fade slot and stand the actor on it.
{
    const read = (file: string) => fs.readFileSync(path.join(__dirname, file), "utf8").replace(/\s+/g, " ");
    const include = read("../render/shaders/includes/height-map.glsl");
    assert.ok(include.includes("float getActorFootprintHeight(vec2 pos, uint plane, float halfSize)"));
    assert.ok(include.includes("height = max(height, getActorHeightInterp(pos + vec2(halfSize, halfSize), plane));"));
    assert.ok(include.includes("for (int x = lowTile.x + 1; x <= highTile.x; x++)"));
    for (const [file, info] of [["player.vert.glsl", "playerInfo"], ["npc.vert.glsl", "npcInfo"]]) {
        const glsl = read(`../render/shaders/${file}`);
        assert.ok(glsl.includes("info.footprintHalf = float(data1.b >> 8);"), file);
        assert.ok(glsl.includes(`localPos.y -= getActorFootprintHeight(${info}.tilePos, ${info}.plane, ${info}.footprintHalf);`), file);
    }
    for (const alpha of [false, true]) {
        let code = "";
        createActorShaderModule({
            createShaderModule: (descriptor: GPUShaderModuleDescriptor) => { code = descriptor.code; return {}; },
        } as GPUDevice, { alpha });
        const wgsl = code.replace(/\s+/g, " ");
        assert.ok(wgsl.includes("info.footprintHalf = f32(data1.b >> 8u);"));
        assert.equal(wgsl.split("localPos.y -= getActorFootprintHeight(info.tilePos, info.plane, info.footprintHalf);").length - 1, 3,
            "players, NPCs and spot animations");
        assert.equal(wgsl.split("localPos.y -= getActorFootprintHeight(info.tilePos, info.plane, 0.0);").length - 1, 1, "projectiles");
        assert.ok(wgsl.includes("height = max(height, f32(getTileHeight(x, z, plane)));"));
    }
    // Every place that fills the slot for a player or an NPC.
    const draw = read("../render/render/draw.ts");
    assert.equal(draw.split("npcFootprint(ecs, host.osrsClient.npcTypeLoader,").length - 1, 2);
    assert.ok(read("../render/player/PlayerRenderer.ts").includes("packFadeAndFootprint(0, playerFootprint(playerEcs, i))"));
    const packing = read("../render/webgpu/actors/actorPacking.ts");
    assert.ok(packing.includes("packFadeAndFootprint(0, playerFootprint(pe, pid))"));
    assert.ok(packing.includes("npcFootprint(ecs, client.npcTypeLoader, ecsId)"));
    // The camera, the NPC highlight and the click boxes follow.
    for (const file of ["../render/render/camera2.ts", "../render/webgpu/camera.ts", "../render/render/interact/highlight2.ts"]) {
        assert.ok(read(file).includes("sampleActorStandingHeightForWorldTile("), file);
    }
    assert.equal(read("../game/scene/SceneRaycaster.ts").split("this.sampleStandingHeightAt(").length - 1, 3);
}

console.log("actor-footprint-height: ok");
