import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { before, beforeEach, test } from "node:test";
import { CollisionDataFlag as Flag } from "@runelite/api/CollisionDataFlag";
import { WorldArea } from "@runelite/api/coords/WorldArea";
import { WorldPoint } from "@runelite/api/coords/WorldPoint";
import { packTemplateChunk } from "../common/instance/InstanceTypes";
import { CollisionFlag, CollisionFlagBits as Bits } from "../common/CollisionFlag";
import { ClientState } from "../game/ClientState";
import { MapManager } from "../game/MapManager";
import { WorldViewManager } from "../game/worldview/WorldViewManager";
import { CollisionMap } from "../rs/scene/CollisionMap";
import { ClientImpl } from "../runelite/impl/ClientImpl";

// Where one can walk and see, from the collision both renderers load with their map squares.

const WALL = 0, WEST = 0, NORTH = 1, EAST = 2, SOUTH = 3, BORDER = 6, NOT_LOADED = 0x40000000, EDGE = 0xffffff;
type Draw = (map: CollisionMap, at: (x: number, y: number) => [number, number]) => void;
let WebGLMapSquare: any, WebGPUMapSquare: any;
let client: any, api: ClientImpl, maps: MapManager<any>;

before(async () => {
    (globalThis as any).self = globalThis;
    for (const extension of [".glsl", ".wgsl", ".vert", ".frag"]) {
        require.extensions[extension] = (module: any, file: string) => { module.exports = readFileSync(file, "utf8"); };
    }
    ({ WebGLMapSquare } = await import("../render/WebGLMapSquare"));
    ({ WebGPUMapSquare } = await import("../render/webgpu/WebGPUMapSquare"));
});

beforeEach(() => {
    Object.assign(ClientState, { baseX: 3200, baseY: 3200, plane: 0, scenePositionReady: true, inInstance: false, instanceTemplateChunks: null });
    maps = new MapManager<any>(4, () => {});
    client = { renderer: { mapManager: maps }, worldViewManager: new WorldViewManager() };
    api = new ClientImpl(client);
});

/** The collision the map builder makes of a square, with what `draw` puts on the plane. */
function collision(baseX: number, baseY: number, span: number, draw: Draw, plane = 0) {
    return [0, 1, 2, 3].map((level) => {
        const map = new CollisionMap(span + 2 * BORDER, span + 2 * BORDER);
        if (level === plane) draw(map, (x, y) => [x - baseX + BORDER, y - baseY + BORDER]);
        return { sizeX: map.sizeX, sizeY: map.sizeY, flags: map.flags };
    });
}

const NO_LOCS = { tileLocOffsetsByLevel: [], tileLocIdsByLevel: [], tileLocTypeRotByLevel: [] };
type Place = { baseX?: number; baseY?: number; span?: number; gpu?: boolean; plane?: number };

function load(mapX: number, mapY: number, draw: Draw = () => {}, { baseX = mapX * 64, baseY = mapY * 64, span = 64, gpu = false, plane }: Place = {}) {
    const Square = gpu ? WebGPUMapSquare : WebGLMapSquare;
    const build = (now: Draw) => collision(baseX, baseY, span, now, plane);
    const map = Object.assign(Object.create(Square.prototype), {
        mapX, mapY, renderPosX: baseX / 64, renderPosY: baseY / 64, borderSize: BORDER, heightMapSize: span + 2 * BORDER,
        collisionMaps: build(draw).map(CollisionMap.fromData), locDataChangedListeners: new Set(),
        npcOccCounts: [], playerOccCounts: [], locIdsAtLocalBuffer: [], locTypeRotsAtLocalBuffer: [], ...NO_LOCS,
        tileLocOffsetsByLevel: [], tileLocTypeRotByLevel: [], delete() {}, setGroup() {}, initAnimatedLocs() {},
    });
    for (const { flags } of map.collisionMaps) {
        map.npcOccCounts.push(new Uint16Array(flags.length));
        map.playerOccCounts.push(new Uint16Array(flags.length));
    }
    maps.addMap(mapX, mapY, map);
    const change = (now: Draw) => {
        const data = { collisionDatas: build(now), ...NO_LOCS, indices: new Int32Array(), vertices: new Uint8Array() };
        if (gpu) map.refreshPartial(data, {}, 0);
        else map.refreshLocSceneMetadata(data);
    };
    return { map, change };
}

const flagAt = (x: number, y: number, plane = 0) => api.getCollisionMaps()[plane].getFlags()[x - ClientState.baseX][y - ClientState.baseY];
const at = (x: number, y: number, plane = 0) => new WorldPoint(x, y, plane);
const area = (x: number, y: number, size = 1, plane = 0) => new WorldArea(x, y, size, size, plane);
const wall = (x: number, y: number, side: number, solid = true): Draw => (map, local) => map.addWall(...local(x, y), WALL, side, solid);
const object = (x: number, y: number, size = 1, solid = true): Draw => (map, local) => map.addLoc(...local(x, y), size, size, solid);
const all = (...parts: Draw[]): Draw => (map, local) => parts.forEach((part) => part(map, local));

test("the flags have the game's numbers", () => {
    for (const [side, name] of [["NORTH", "N"], ["EAST", "E"], ["SOUTH", "S"], ["WEST", "W"]] as const) {
        assert.equal(Flag[`BLOCK_MOVEMENT_${side}`], Bits[`WALL_${side}`], name);
        assert.equal(Flag[`BLOCK_LINE_OF_SIGHT_${side}`], Bits[`WALL_${side}_PROJECTILE_BLOCKER`], name);
    }
    for (const corner of ["NORTH_EAST", "SOUTH_EAST", "SOUTH_WEST", "NORTH_WEST"] as const) {
        assert.equal(Flag[`BLOCK_MOVEMENT_${corner}`], Bits[`WALL_${corner}`]);
    }
    assert.deepEqual([Flag.BLOCK_MOVEMENT_OBJECT, Flag.BLOCK_MOVEMENT_FLOOR_DECORATION, Flag.BLOCK_MOVEMENT_FLOOR, Flag.BLOCK_LINE_OF_SIGHT_FULL],
        [Bits.OBJECT, Bits.FLOOR_DECORATION, Bits.FLOOR, Bits.OBJECT_PROJECTILE_BLOCKER]);
    assert.equal(Flag.BLOCK_MOVEMENT_FULL, Bits.OBJECT | Bits.FLOOR_DECORATION | Bits.FLOOR);
});

test("the scene's flags come from every square it reaches over", () => {
    assert.equal(flagAt(3210, 3210), NOT_LOADED);
    load(50, 50, all(object(3210, 3212, 2), (map, local) => map.setBlockedByFloor(...local(3263, 3205))));
    load(51, 50, wall(3264, 3205, WEST), { gpu: true });
    const planes = api.getCollisionMaps();
    assert.deepEqual([planes.length, planes[0].getFlags().length, planes[0].getFlags()[0].length], [4, 104, 104]);
    for (const [x, y] of [[3210, 3212], [3211, 3213]]) assert.equal(flagAt(x, y), Flag.BLOCK_MOVEMENT_OBJECT | Flag.BLOCK_LINE_OF_SIGHT_FULL);
    assert.equal(flagAt(3212, 3212), 0);
    assert.equal(flagAt(3263, 3205), Flag.BLOCK_MOVEMENT_FLOOR);
    assert.equal(flagAt(3264, 3205), Flag.BLOCK_MOVEMENT_WEST | Flag.BLOCK_LINE_OF_SIGHT_WEST);
    assert.equal(flagAt(3210, 3212, 1), 0, "another plane has its own");
    assert.equal(flagAt(3210, 3270), NOT_LOADED, "no square came for it yet");
    // The game closes the edge of its scene.
    assert.deepEqual([3200, 3201, 3298, 3299].map((x) => flagAt(x, 3210)), [EDGE, 0, 0, EDGE]);
    load(50, 51);
    assert.deepEqual([3200, 3201, 3298, 3299].map((y) => flagAt(3210, y)), [EDGE, 0, 0, EDGE]);
    assert.equal(api.getTopLevelWorldView().getCollisionMaps(), planes);

    maps.removeMap(50, 50);
    assert.equal(flagAt(3210, 3212), NOT_LOADED);
});

test("a region load moves them, and an instance has its own place", () => {
    load(50, 50, object(3240, 3240));
    assert.equal(api.getCollisionMaps()[0].getFlags()[40][40] & Flag.BLOCK_MOVEMENT_FULL, Flag.BLOCK_MOVEMENT_OBJECT);
    Object.assign(ClientState, { baseX: 3208, baseY: 3216 });
    const flags = api.getCollisionMaps()[0].getFlags();
    assert.equal(flags[32][24] & Flag.BLOCK_MOVEMENT_FULL, Flag.BLOCK_MOVEMENT_OBJECT);
    assert.equal(flags[40][40], 0);

    maps.removeMap(50, 50);
    Object.assign(ClientState, { baseX: 6400, baseY: 6400, inInstance: true });
    load(100, 100, object(6500, 6420), { baseX: 6400, baseY: 6400, span: 104 });
    assert.equal(flagAt(6500, 6420), EDGE);
    Object.assign(ClientState, { baseX: 6408 });
    assert.equal(flagAt(6500, 6420), Flag.BLOCK_MOVEMENT_OBJECT | Flag.BLOCK_LINE_OF_SIGHT_FULL);

    // One chunk of the lowest plane has something in it: tiles 8 to 15 both ways.
    const grids = Array.from({ length: 4 }, () => Array.from({ length: 13 }, () => new Array(13).fill(-1)));
    grids[0][1][1] = packTemplateChunk(0, 400, 400, 0);
    Object.assign(ClientState, { baseX: 6400, instanceTemplateChunks: grids });
    assert.deepEqual([8, 15, 16].map((tile) => flagAt(6400 + tile, 6415)), [0, 0, NOT_LOADED]);
    assert.deepEqual([flagAt(6415, 6416), flagAt(6410, 6410, 1)], [NOT_LOADED, NOT_LOADED]);
});

test("a region load to the north alone moves them, and so does another renderer", () => {
    load(50, 50, object(3240, 3240));
    assert.equal(flagAt(3240, 3240) & Flag.BLOCK_MOVEMENT_FULL, Flag.BLOCK_MOVEMENT_OBJECT);
    ClientState.baseY = 3208;
    assert.equal(api.getCollisionMaps()[0].getFlags()[40][32] & Flag.BLOCK_MOVEMENT_FULL, Flag.BLOCK_MOVEMENT_OBJECT);
    assert.equal(api.getCollisionMaps()[0].getFlags()[40][40], 0);
    client.renderer = { mapManager: (maps = new MapManager<any>(4, () => {})) };
    assert.equal(flagAt(3240, 3240), NOT_LOADED);
    load(50, 50, object(3241, 3240), { gpu: true });
    assert.deepEqual([3240, 3241].map((x) => flagAt(x, 3240) & Flag.BLOCK_MOVEMENT_FULL), [0, Flag.BLOCK_MOVEMENT_OBJECT]);
});

for (const gpu of [false, true]) {
    test(`a door that opens, on ${gpu ? "WebGPU" : "WebGL"}`, () => {
        const { change } = load(50, 50, wall(3210, 3210, EAST), { gpu });
        const view = api.getTopLevelWorldView(), flags = api.getCollisionMaps()[0].getFlags();
        assert.ok(!area(3210, 3210).canTravelInDirection(view, 1, 0));
        assert.ok(!area(3210, 3210).hasLineOfSightTo(view, at(3213, 3210)));
        change(wall(3211, 3210, NORTH));
        assert.ok(area(3210, 3210).canTravelInDirection(view, 1, 0));
        assert.ok(area(3210, 3210).hasLineOfSightTo(view, at(3213, 3210)));
        assert.ok(!area(3211, 3210).canTravelInDirection(view, 0, 1));
        assert.equal(api.getCollisionMaps()[0].getFlags(), flags);
    });
}

test("nobody who stands there is in them", () => {
    const { map } = load(50, 50);
    map.incNpcOcc(0, 10, 10);
    map.incPlayerOcc(0, 11, 10);
    assert.equal(map.getCollisionFlag(0, 10, 10), CollisionFlag.BLOCK_NPCS);
    assert.deepEqual([flagAt(3210, 3210), flagAt(3211, 3210)], [0, 0]);
});

test("a boat's deck has its own", () => {
    const grid = Array.from({ length: 13 }, () => new Array(13).fill(packTemplateChunk(0, 400, 50, 0)));
    client.worldViewManager.createWorldView(3, 104, 104, {
        baseX: 6400 - 48, baseY: 800 - 48, regionX: 800, regionY: 100, sizeXEntity: 8, sizeZEntity: 16, templateChunks: [grid, grid, grid, grid],
    });
    load(203, 203, object(6402, 803), { baseX: 6400 - 48, baseY: 800 - 48, span: 104 });
    const view = api.getWorldView(3)!, flags = view.getCollisionMaps()[0].getFlags();
    assert.deepEqual([flags.length, flags[0].length], [8, 16]);
    assert.deepEqual([flags[2][3], flags[0][0], flags[7][15]], [Flag.BLOCK_MOVEMENT_OBJECT | Flag.BLOCK_LINE_OF_SIGHT_FULL, 0, 0]);
    assert.ok(!area(6401, 803).canTravelInDirection(view, 1, 0) && area(6401, 804).canTravelInDirection(view, 1, 0));
    assert.ok(!area(6400, 804).canTravelInDirection(view, -1, 0) && !area(6407, 804).canTravelInDirection(view, 1, 0), "off the deck");
    Object.assign(ClientState, { baseX: 6400, baseY: 800 });
    assert.equal(flagAt(6402, 803), NOT_LOADED, "it is not the main scene's");
    for (const [sizeXEntity, sizeZEntity] of [[16, 16], [16, 8]]) {
        client.worldViewManager.createWorldView(3, 104, 104, { baseX: 6400 - 48, baseY: 800 - 48, regionX: 800, regionY: 100, sizeXEntity, sizeZEntity });
        const larger = view.getCollisionMaps()[0].getFlags();
        assert.deepEqual([larger.length, larger[0].length], [sizeXEntity, sizeZEntity], "its number went to another boat");
    }
});

test("canTravelInDirection", () => {
    load(50, 50, all(wall(3210, 3210, EAST, false), object(3220, 3220), wall(3230, 3230, NORTH)));
    const view = api.getTopLevelWorldView();
    const goes = (from: WorldArea, dx: number, dy: number) => from.canTravelInDirection(view, dx, dy);
    assert.ok(!goes(area(3210, 3210), 1, 0) && !goes(area(3211, 3210), -1, 0), "a wall, from both sides");
    assert.ok(goes(area(3210, 3210), -1, 0) && goes(area(3210, 3210), 0, 1) && goes(area(3210, 3210), 0, 0));
    assert.ok(!goes(area(3219, 3220), 1, 0) && !goes(area(3219, 3219), 1, 1) && !goes(area(3219, 3220), 1, 1), "an object, also past its corner");
    assert.ok(goes(area(3218, 3219), 1, 1));
    assert.ok(!goes(area(3219, 3220), 5, 0), "only which way counts");
    // Two tiles wide: the object beside one of them, and a wall between the tiles it would stand on.
    assert.ok(!goes(area(3218, 3219, 2), 1, 0) && goes(area(3218, 3218, 2), 1, 0) && !goes(area(3218, 3218, 2), 1, 1));
    assert.ok(!goes(area(3228, 3230, 2), 1, 0) && goes(area(3228, 3231, 2), 1, 0) && goes(area(3229, 3230), 1, 0));

    const asked: number[][] = [];
    const isFree = (point: WorldPoint) => asked.push([point.getX(), point.getY(), point.getPlane()]) > 0 && point.getX() !== 3241;
    assert.ok(area(3240, 3240, 2).canTravelInDirection(view, 0, 1, () => true));
    assert.ok(!area(3239, 3240, 2).canTravelInDirection(view, 1, 0, isFree));
    assert.deepEqual(asked, [[3241, 3240, 0]]);

    assert.ok(!goes(area(3100, 3240), 1, 0), "not in the scene");
    assert.ok(goes(area(3100, 3240), 0, 0), "standing still always goes");
    assert.ok(!goes(area(3303, 3240), 1, 0) && !goes(area(3201, 3240), -1, 0), "out of it");
    assert.ok(goes(area(3210, 3210, 1, 1), 1, 0), "no wall upstairs");
});

test("hasLineOfSightTo", () => {
    load(50, 50, all(wall(3210, 3210, EAST), wall(3210, 3220, EAST, false), object(3230, 3230, 3), object(3240, 3230, 1, false)));
    const view = api.getTopLevelWorldView();
    const sees = (from: WorldArea, to: WorldArea | WorldPoint) => from.hasLineOfSightTo(view, to);
    assert.ok(!sees(area(3208, 3210), at(3213, 3210)) && !sees(area(3213, 3210), at(3208, 3210)), "a wall");
    assert.ok(sees(area(3208, 3211), at(3213, 3211)) && sees(area(3208, 3220), at(3213, 3220)), "beside it, and over a fence");
    assert.ok(!sees(area(3228, 3231), at(3235, 3231)) && !sees(area(3231, 3228), at(3231, 3235)) && sees(area(3238, 3230), at(3242, 3230)), "a rock, and a low one");
    assert.ok(sees(area(3228, 3229, 2), at(3235, 3229)), "one of its tiles is enough");
    assert.ok(sees(area(3250, 3250), at(3253, 3251)) && !sees(area(3250, 3250, 3), at(3251, 3251)), "not what it stands on");
    assert.ok(!sees(area(3250, 3250), at(3251, 3250, 1)) && !sees(area(3250, 3250), at(3150, 3250)));
});

test("both answer as RuneLite's own code on 240,000 random places", () => {
    let seed = 12345n;
    const random = (below: number) => {
        seed = (seed * 1103515245n + 12345n) & 0x7fffffffn;
        return Number((seed >> 8n) % BigInt(below));
    };
    const bits = [1, 2, 4, 8, 16, 32, 64, 128, 0x100, 0x400, 0x1000, 0x4000, 0x10000, 0x20000, 0x40000, 0x200000];
    const answers = createHash("sha256");
    for (let scene = 0; scene < 400; scene++) {
        const flags = Array.from({ length: 20 }, () => new Int32Array(20)), rarity = (2 + random(12)) * 4;
        for (const column of flags) for (let y = 0; y < 20; y++) for (const bit of bits) if (random(rarity) === 0) column[y] |= bit;
        const view: any = {
            getId: () => -1, isTopLevel: () => true, getPlane: () => 0, getBaseX: () => 3200, getBaseY: () => 3200,
            getSizeX: () => 20, getSizeY: () => 20, getCollisionMaps: () => [{ getFlags: () => flags }],
        };
        let line = "";
        for (let i = 0; i < 600; i++) {
            const size = 1 + random(4), otherSize = 1 + random(4), x = 3201 + random(14), y = 3201 + random(14);
            const from = new WorldArea(x, y, size, random(3) === 0 ? 1 + random(4) : size, 0);
            const otherX = 3201 + random(14), to = area(otherX, 3201 + random(14), otherSize);
            const dx = random(3) - 1, dy = random(3) - 1, every = 2 + random(6);
            line += +from.canTravelInDirection(view, dx, dy, (point) => (point.getX() * 7 + point.getY() * 3) % every !== 0);
            line += `${+from.canTravelInDirection(view, dx, dy)}${+from.hasLineOfSightTo(view, to)}`;
        }
        answers.update(`${line}\n`);
    }
    // Of net.runelite.api.coords.WorldArea at 1.13.10, run on the same places.
    assert.equal(answers.digest("hex"), "c9c4926f1f30e616ccf94b67959371ce3f4e47befe962f882bcd056d221dbf53");
});
