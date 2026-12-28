import assert from "node:assert/strict";
import { test } from "node:test";
import { finishBuild } from "../common/utils/BuildSteps";
import { createEmptyTemplateChunks, packTemplateChunk } from "../common/instance/InstanceTypes";
import { HdGroundMaterial } from "../game/plugins/hd/HdGroundMaterials";
import type { AtmosphereFrame } from "../game/plugins/realweather/WeatherAtmosphere";
import { WEATHER_CLIMATE_CHANNELS, WEATHER_CLIMATE_RADIUS, WEATHER_CLIMATE_SIZE,
    WeatherClimateMode } from "../game/plugins/realweather/WeatherClimateMask";
import { Scene } from "../rs/scene/Scene";
import type { SceneTileModel } from "../rs/scene/SceneTileModel";
import { TILE_FLAG_FORCE_LOWEST_PLANE, TILE_FLAG_UNDER_ROOF } from "../game/scene/TileRenderFlags";
import {
    WEATHER_DEPOSITION_LAYER,
    WEATHER_GROUND_SIZE,
    WEATHER_INVALID_GROUND_HEIGHT,
    WEATHER_LAND_COVERAGE,
    WEATHER_MAX_SNOW_DEPTH,
    WEATHER_SHELTER_MASK_LAYER,
    WEATHER_SURFACE_RESOLUTION,
    WEATHER_SURFACE_SIZE,
    WEATHER_TRACK_RESOLUTION,
    WEATHER_TRACK_SIZE,
    WEATHER_TRACK_CHANNELS,
    WeatherGround,
    weatherGroundRunoff,
} from "../game/plugins/realweather/WeatherGround";
import { actorTouchesSnow } from "../render/ActorVisibility";
import { getMapSquareId } from "../rs/map/MapFileIndex";
import { recordNpcSnowContact, type NpcGroundContact } from "../render/npc/NpcGroundContact";
import type { SceneModel } from "../render/buffer/SceneBuffer";
import { buildWeatherObjectTops, OBJECT_TOP_RESOLUTION, WEATHER_FULL_SHELTER } from "../render/loader/WeatherObjectTopData";
import { WeatherMapRefresh } from "../render/loader/WeatherMapRefresh";

const humanContact: NpcGroundContact = { bottom: 0, height: 195, width: 30, length: 26 };
const smallContact: NpcGroundContact = { bottom: 1, height: 13, width: 18, length: 30 };

const origin = 3200;
const span = 16;
const unrestricted = { previewWeather: "Automatic", weather: true, reducedEffects: false, regionalLogic: false } as const;
const snowfall = {
    kind: "Heavy snow",
    surface: true,
    climate: "temperate",
    snow: 1,
    rain: 0,
    temperature: -8,
    wind: 1.1,
    windDirection: [1, 0],
} as AtmosphereFrame;

function testTerrain() {
    const heights = new Int16Array(span * span * 4);
    for (let z = 0; z < span; z++) heights[z * span + 11] = 30;
    const overlays = [Array.from({ length: span }, () => new Int16Array(span))];
    overlays[0][4][3] = 5;
    const map = {
        id: 1,
        borderSize: 0,
        heightMapSize: span,
        heightMapData: heights,
        tileOverlays: overlays,
        getLocalTileSpan: () => span,
        getRenderBaseWorldX: () => origin,
        getRenderBaseWorldY: () => origin,
        getGroundMaterial: (plane: number, x: number) => plane !== 0
            ? HdGroundMaterial.NONE : x >= 7 ? HdGroundMaterial.COBBLE : HdGroundMaterial.GRASS,
        getTileRenderFlag: (plane: number, x: number, z: number) => plane === 1 && x === 3 && z === 3 ? 4 : 0,
    };
    return {
        playerPosUni: [origin + 6.5, origin + 5.5],
        osrsClient: {
            loaderFactory: { getOverlayTypeLoader: () => ({ load: (id: number) => ({ textureId: id === 4 ? 1 : -1 }) }) },
        },
        mapManager: { worldEntityMapIds: new Set<number>(), visibleMaps: [map] },
    };
}

function coverage(ground: WeatherGround, x: number, z: number, channel: number): number {
    const i = Math.floor((origin + x - ground.originX) * WEATHER_SURFACE_RESOLUTION);
    const j = Math.floor((origin + z - ground.originZ) * WEATHER_SURFACE_RESOLUTION);
    const value = ground.coverage[(j * WEATHER_SURFACE_SIZE + i) * 4 + channel];
    return channel === 1 ? value * WEATHER_MAX_SNOW_DEPTH : value;
}

function displacement(ground: WeatherGround, x: number, z: number, channel = 0): number {
    const i = Math.floor((origin + x - ground.originX) * WEATHER_TRACK_RESOLUTION);
    const j = Math.floor((origin + z - ground.originZ) * WEATHER_TRACK_RESOLUTION);
    return ground.trackMask[(j * WEATHER_TRACK_SIZE + i) * WEATHER_TRACK_CHANNELS + channel] * WEATHER_MAX_SNOW_DEPTH;
}

const MATURE_SNOW_AT = 170_000;

function matureSnow(ground: WeatherGround, host: Parameters<WeatherGround["update"]>[0]) {
    for (let now = 0; now <= MATURE_SNOW_AT; now += 500) ground.update(host, snowfall, now);
}

function nearbyFootprint(ground: WeatherGround, x: number, z: number, channel = 0) {
    let amount = 0;
    for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
            amount = Math.max(amount, displacement(ground, x + dx * 0.125, z + dz * 0.125, channel));
        }
    }
    return amount;
}

test("ground weather retains sloped snow and separates wetness from gloss", () => {
    const ground = new WeatherGround();
    const host = testTerrain();
    const rain = { ...snowfall, rain: 1, snow: 0, temperature: 16 };
    for (let now = 0; now <= 15_000; now += 250) ground.update(host, rain, now);
    assert.ok(coverage(ground, 2.5, 4.5, 0) > 80);
    assert.ok(coverage(ground, 8.5, 4.5, 2) > coverage(ground, 2.5, 4.5, 2) * 3);
    assert.equal(coverage(ground, 3.5, 3.5, 0), 0);
    assert.equal(coverage(ground, 4.5, 3.5, 0), 0);

    for (let now = 15_250; now <= 20_000; now += 250) ground.update(host, snowfall, now);
    assert.ok(coverage(ground, 8.5, 4.5, 1) < 50, "the first seconds of snowfall leave a light dusting");
    for (let now = 20_500; now <= 176_000; now += 500) ground.update(host, snowfall, now);
    const corners = ((origin + 4 - ground.originZ) * WEATHER_GROUND_SIZE + origin + 10 - ground.originX) * 4;
    assert.deepEqual(Array.from(ground.data.subarray(corners, corners + 4), height => height + 0), [0, -1.875, 0, -1.875]);
    const water = ((origin + 3 - ground.originZ) * WEATHER_GROUND_SIZE + origin + 4 - ground.originX) * 4;
    assert.equal(ground.data[water], WEATHER_INVALID_GROUND_HEIGHT);
    const slopeSnow = coverage(ground, 10.5, 4.5, 1);
    assert.ok(slopeSnow > 45);
    assert.ok(slopeSnow < coverage(ground, 8.5, 4.5, 1));
});

test("a busy 15 FPS scene spreads settlement across frames and publishes the same complete atlas", (t) => {
    const host = testTerrain();
    const size = WEATHER_GROUND_SIZE;
    const map = host.mapManager.visibleMaps[0];
    map.getLocalTileSpan = () => size;
    map.heightMapSize = size;
    map.heightMapData = new Int16Array(size * size * 4);
    host.playerPosUni = [origin + size / 2, origin + size / 2];
    const reference = new WeatherGround();
    const sliced = new WeatherGround();
    for (let now = -4_000; now <= 0; now += 250) {
        reference.update(host, snowfall, now);
        sliced.update(host, snowfall, now);
    }
    const before = sliced.coverage;
    const bytes = before.slice();
    // Exhaust the time budget on each row: only the guaranteed minimum work per frame runs.
    let clock = 0;
    t.mock.method(performance, "now", () => clock += 3);
    for (const now of [64, 128, 192, 256, 320, 384]) {
        assert.equal(sliced.update(host, snowfall, now), false);
        assert.equal(sliced.coverage, before);
        assert.deepEqual(sliced.coverage, bytes);
    }
    assert.equal(reference.update(host, snowfall, 256), true);
    assert.equal(sliced.update(host, snowfall, 448), true);
    assert.deepEqual(sliced.coverage, reference.coverage);
    assert.deepEqual(sliced.data, reference.data);
    assert.deepEqual(sliced.shelter.data, reference.shelter.data);

    // Recenter during the next partial pass. Only finish the new view and keep overlapping snow.
    assert.equal(sliced.update(host, snowfall, 512), false);
    reference.update(host, snowfall, 512);
    host.playerPosUni[0] += 16;
    assert.equal(sliced.update(host, snowfall, 576), true);
    reference.update(host, snowfall, 576);
    assert.equal(sliced.originX, reference.originX);
    assert.deepEqual(sliced.coverage, reference.coverage);
    assert.deepEqual(sliced.shelter.data, reference.shelter.data);
});

test("moving players and NPCs compact snow, with no trail across teleports or roofs", () => {
    const ground = new WeatherGround();
    const terrain = testTerrain();
    let playerX = 1;
    let npcX = 1;
    const host = {
        ...terrain,
        frameSnowActors: { players: new Set([0]), npcs: new Map([[0, humanContact]]) },
        osrsClient: {
            loaderFactory: terrain.osrsClient.loaderFactory,
            playerEcs: {
                getAllActiveIndices: () => [0].values(),
                getServerIdForIndex: () => 1,
                getWorldViewId: () => -1,
                getIsHidden: () => false,
                getX: () => (origin + playerX) * 128,
                getY: () => (origin + 3.5) * 128,
                getLevel: () => 0,
            },
            npcEcs: {
                getServerId: () => 3,
                getNpcTypeId: () => 4,
                getWorldViewId: () => -1,
                getWorldX: () => (origin + npcX) * 128,
                getWorldY: () => (origin + 5.5) * 128,
                getLevel: () => 0,
            },
        },
    };
    matureSnow(ground, host);
    for (let step = 1; step <= 14; step++) {
        playerX += 0.34;
        npcX += 0.34;
        ground.update(host, snowfall, MATURE_SNOW_AT + step * 75);
    }
    ground.update(host, snowfall, MATURE_SNOW_AT + 1_250);
    const trail = (z: number) => Array.from({ length: 16 }, (_, i) =>
        nearbyFootprint(ground, 1.125 + i * 0.25, z));
    const playerMarks = trail(3.5);
    const npcMarks = trail(5.5);
    assert.ok(Math.max(...playerMarks) > 45);
    assert.ok(Math.max(...npcMarks) > 45);
    const straightLine = Array.from({ length: 30 }, (_, i) =>
        displacement(ground, 1.0625 + i * 0.125, 5.5));
    assert.ok(straightLine.some(depth => depth === 0) && straightLine.some(depth => depth > 30),
        "straight movement leaves separated impacts rather than a continuous hollow");

    let removed = 0, deposited = 0;
    for (let i = 0; i < ground.trackMask.length; i += WEATHER_TRACK_CHANNELS) {
        removed += ground.trackMask[i];
        deposited += ground.trackMask[i + 1];
    }
    assert.ok(Math.abs(removed - deposited) <= removed * 0.025, "the footfall redistributes displaced snow");
    for (const x of [3.5, 4.5]) {
        assert.equal(nearbyFootprint(ground, x, 3.5), 0);
        assert.equal(nearbyFootprint(ground, x, 3.5, 1), 0);
    }
    npcX = 13;
    ground.update(host, snowfall, MATURE_SNOW_AT + 1_350);
    ground.update(host, snowfall, MATURE_SNOW_AT + 1_500);
    assert.equal(nearbyFootprint(ground, 8.625, 5.5), 0);

    host.playerPosUni[0] += 16;
    ground.update(host, snowfall, MATURE_SNOW_AT + 1_550);
    assert.ok(Math.max(...trail(5.5)) > 45);
    for (let elapsed = 2_000; elapsed <= 10_000; elapsed += 500) ground.update(host, snowfall, MATURE_SNOW_AT + elapsed);
    const afterTenSeconds = Math.max(...trail(5.5));
    assert.ok(afterTenSeconds > 24 && afterTenSeconds < Math.max(...npcMarks), "fresh snow gradually fills a footfall");
    for (let elapsed = 10_500; elapsed <= 55_000; elapsed += 500) ground.update(host, snowfall, MATURE_SNOW_AT + elapsed);
    assert.equal(Math.max(...trail(5.5)), 0, "a long snowfall fills the depressions completely");
});

test("snow footfalls update between terrain rebuilds and preserve powder at a turn", () => {
    const ground = new WeatherGround();
    const terrain = testTerrain();
    let x = 1.5, z = 6.5;
    const host = {
        ...terrain,
        osrsClient: {
            ...terrain.osrsClient,
            playerEcs: {
                getAllActiveIndices: () => [0].values(),
                getServerIdForIndex: () => 1,
                getWorldViewId: () => -1,
                getIsHidden: () => false,
                getX: () => (origin + x) * 128,
                getY: () => (origin + z) * 128,
                getLevel: () => 0,
            },
        },
    };
    matureSnow(ground, host);

    const revision = ground.trackRevision;
    x += 0.2;
    assert.equal(ground.update(host, snowfall, MATURE_SNOW_AT + 40), false, "terrain has not rebuilt");
    assert.ok(ground.trackRevision > revision, "the renderer can already upload the footfall");
    assert.ok(ground.trackUpload.width < 16 && ground.trackUpload.height < 16, "only the changed texels are uploaded");
    assert.ok(nearbyFootprint(ground, 1.625, 6.5) > 40);
    assert.equal(displacement(ground, 2.125, 6.5), 0, "snow ahead of the moving actor stays intact");

    for (let step = 2; step <= 10; step++) {
        if (step <= 5) x += 0.2;
        else z += 0.2;
        ground.update(host, snowfall, MATURE_SNOW_AT + step * 40);
    }
    assert.ok(nearbyFootprint(ground, 2.125, 6.5) > 40, "one footfall remains on the approach");
    assert.ok(nearbyFootprint(ground, 2.5, 7.125) > 40, "footfalls continue in the new direction");
    assert.equal(displacement(ground, 2.125, 6.875), 0, "the inside of the turn preserves its snow");
    const standing = ground.trackRevision;
    ground.update(host, snowfall, MATURE_SNOW_AT + 440);
    assert.equal(ground.trackRevision, standing, "a stationary actor does not upload another footfall");
});

test("snow follows submitted actors and breaks a trail when an NPC stops drawing", () => {
    const ground = new WeatherGround();
    const terrain = testTerrain();
    let x = 1.5;
    const map = terrain.mapManager.visibleMaps[0];
    const groundMaterial = map.getGroundMaterial;
    map.getGroundMaterial = (plane, x, z) => plane === 1 && z === 11
        ? HdGroundMaterial.GRASS : groundMaterial(plane, x, z);
    const npcs = new Map([[3, humanContact], [4, humanContact]]);
    recordNpcSnowContact(npcs, 0, humanContact, 10);
    recordNpcSnowContact(npcs, 2, { ...humanContact, bottom: -36 }, 10);
    recordNpcSnowContact(npcs, 5, smallContact, 10);
    const host = {
        ...terrain,
        frameSnowActors: { players: new Set([0, 2]), npcs },
        getPlayerRawPlane: () => 0,
        osrsClient: {
            ...terrain.osrsClient,
            clientPlugins: { playerElevation: (serverId: number) => serverId === 12 ? 70 : 0 },
            playerEcs: {
                getAllActiveIndices: () => [0, 1, 2].values(),
                getServerIdForIndex: (id: number) => id + 10,
                getWorldViewId: () => -1,
                getIsHidden: () => false,
                getX: () => (origin + x) * 128,
                getY: (id: number) => (origin + (id === 2 ? 4.5 : 5.5 + id)) * 128,
                getLevel: () => 0,
            },
            npcEcs: {
                getServerId: (id: number) => id + 20,
                getNpcTypeId: () => 4,
                getWorldViewId: (id: number) => id === 3 ? 0 : -1,
                getWorldX: () => (origin + x) * 128,
                getWorldY: (id: number) => (origin + (id === 5 ? 2.5 : 7.5 + id)) * 128,
                getLevel: (id: number) => id === 4 ? 1 : 0,
            },
        },
    };
    matureSnow(ground, host);
    x += 0.2;
    ground.update(host, snowfall, MATURE_SNOW_AT + 40);
    assert.ok(nearbyFootprint(ground, 1.625, 5.5) > 40, "the drawn player leaves a trail");
    assert.ok(nearbyFootprint(ground, 1.625, 7.5) > 40, "the drawn NPC leaves a trail");
    assert.ok(coverage(ground, 1.625, 11.5, 1) > 60, "the upper floor can hold snow");
    for (const z of [4.5, 6.5, 8.5, 9.5, 10.5, 11.5]) {
        assert.equal(nearbyFootprint(ground, 1.625, z), 0, "undrawn, airborne, transported and off-plane actors leave no trail");
    }

    npcs.delete(0);
    x += 0.2;
    ground.update(host, snowfall, MATURE_SNOW_AT + 80);
    npcs.set(0, humanContact);
    x += 0.2;
    ground.update(host, snowfall, MATURE_SNOW_AT + 120);
    assert.equal(displacement(ground, 2.125, 7.5), 0, "drawing again does not connect across the gap");
    x += 0.2;
    ground.update(host, snowfall, MATURE_SNOW_AT + 160);
    assert.ok(nearbyFootprint(ground, 2.25, 7.5) > 40, "the NPC resumes displacement with visible movement");
    const small = nearbyFootprint(ground, 1.625, 2.5);
    const human = nearbyFootprint(ground, 1.625, 7.5);
    assert.ok(small > 0 && small < human, `small animal impression (${small}) and human sole (${human})`);
    assert.equal(displacement(ground, 1.625, 2.1875), 0, "small tracks stay close to the animal's center");
});

function face(x: number, y: number, water = false, upsideDown = false): SceneModel {
    return {
        sceneHeight: 0,
        heightOffset: 0,
        sceneX: x * 128,
        sceneZ: 0,
        model: {
            faceCount: 1,
            faceColors3: new Int32Array([0]),
            verticesX: new Int32Array([0, 128, 0]),
            verticesY: new Int32Array([y, y, y]),
            verticesZ: new Int32Array([0, 0, 128]),
            indices1: new Int32Array([0]),
            indices2: new Int32Array([upsideDown ? 2 : 1]),
            indices3: new Int32Array([upsideDown ? 1 : 2]),
            faceTextures: new Int32Array([water ? 24 : -1]),
        },
    } as SceneModel;
}

test("enabling weather refreshes nearby and distant resident maps one at a time", () => {
    const refresh = new WeatherMapRefresh();
    const square = (mapX: number, mapY: number, farOnly = false) => ({
        mapX, mapY, farOnly, canRender: () => true, delete() {},
    });
    const local = square(50, 50);
    const adjacent = square(51, 50);
    const far = square(49, 50, true);
    const deck = square(50, 51);
    const east = square(52, 50);
    const west = square(48, 50);
    const outsideGrid = square(53, 50);
    const pending = new Set<number>();
    const requests: [number, number][] = [];
    let pendingInstance = true, instanceRebuilds = 0;
    const host = {
        playerPosUni: new Float32Array([3240, 3240]),
        instanceActive: false,
        instanceSceneMap: { mapX: 50, mapY: 50 },
        hasPendingMapStreamingWork: () => pendingInstance,
        scheduleInstanceLocRebuild: () => { instanceRebuilds++; },
        mapManager: {
            visibleMaps: [far, deck, west, outsideGrid, east, local, adjacent],
            getMap: () => local,
            isMapInTargetGrid: (x: number) => x !== outsideGrid.mapX,
            worldEntityMapIds: new Set([getMapSquareId(deck.mapX, deck.mapY)]),
            loadingMapIds: pending,
            loadMap(x: number, y: number, force: boolean) {
                assert.equal(force, true, "a resident square is rebuilt in place");
                requests.push([x, y]);
                pending.add(getMapSquareId(x, y));
            },
        },
    };
    refresh.update(host, 0, true);
    refresh.update(host, 300, true);
    assert.deepEqual(requests, [[50, 50]]);
    assert.ok(host.mapManager.visibleMaps.includes(local));
    Object.assign(local, { weatherObjectTops: {} });
    pending.clear();
    refresh.update(host, 600, true);
    assert.deepEqual(requests, [[50, 50], [51, 50]]);
    Object.assign(adjacent, { weatherObjectTops: {} });
    pending.clear();
    refresh.update(host, 900, true);
    refresh.update(host, 1200, true);
    assert.deepEqual(requests, [[50, 50], [51, 50], [52, 50]]);
    Object.assign(east, { weatherObjectTops: {} });
    pending.clear();
    refresh.update(host, 1500, true);
    assert.deepEqual(requests, [[50, 50], [51, 50], [52, 50], [48, 50]]);
    Object.assign(west, { weatherObjectTops: {} });
    pending.clear();
    refresh.update(host, 1800, true);
    assert.equal(requests.length, 4, "only detailed squares in the target grid are refreshed");

    delete (local as typeof local & { weatherObjectTops?: unknown }).weatherObjectTops;
    host.instanceActive = true;
    refresh.update(host, 2100, true);
    assert.equal(instanceRebuilds, 0, "an instance already building is left to finish");
    pendingInstance = false;
    refresh.update(host, 2400, true);
    assert.equal(instanceRebuilds, 1);
    refresh.update(host, 2700, true);
    assert.equal(instanceRebuilds, 1, "failed instance backfills do not retry every frame");

    host.instanceActive = false;
    refresh.update(host, 3500, false);
    refresh.update(host, 3800, false);
    assert.deepEqual(requests.slice(4), [[51, 50]], "disabling restores ordinary geometry one square at a time");
});

test("ground weather picks up object coverage when a replacement square finishes", () => {
    const host = testTerrain();
    const ground = new WeatherGround();
    ground.update(host, snowfall, 0);
    ground.update(host, snowfall, 500);
    assert.equal(ground.objectTopsActive, false);
    const oldRevision = ground.objectRevision;

    const weatherObjectTops = finishBuild(buildWeatherObjectTops([face(1, -64)], span, { isTransparent: () => false }));
    host.mapManager.visibleMaps[0] = { ...host.mapManager.visibleMaps[0], weatherObjectTops } as typeof host.mapManager.visibleMaps[number];
    assert.equal(ground.update(host, snowfall, 1000), true);
    assert.equal(ground.objectTopsActive, true);
    assert.ok(ground.objectRevision > oldRevision);
});

test("snow settles near scenery before it whitens open ground", () => {
    const terrain = testTerrain();
    const weatherObjectTops = finishBuild(buildWeatherObjectTops([face(1, -64)], span, { isTransparent: () => false }));
    const map = { ...terrain.mapManager.visibleMaps[0], weatherObjectTops };
    const host = { ...terrain, mapManager: { ...terrain.mapManager, visibleMaps: [map] } };
    const ground = new WeatherGround();
    for (let now = 0; now <= 10_000; now += 500) ground.update(host, snowfall, now);
    const near = coverage(ground, 2.125, 0.375, 1);
    const open = coverage(ground, 6.125, 0.375, 1);
    assert.ok(near >= 3 * open && near < 50, `edge: ${near}, open ground: ${open}`);
    for (let now = 10_500; now <= MATURE_SNOW_AT; now += 500) ground.update(host, snowfall, now);
    assert.ok(coverage(ground, 6.125, 0.375, 1) > open * 5);
});

test("snow beside a thin diagonal wall spreads across the same tile", () => {
    const terrain = testTerrain();
    const wall = face(1, -64);
    wall.model.verticesX.set([96, 224, 224]);
    wall.model.verticesZ.set([16, 144, 144]);
    wall.model.verticesY.set([-64, -64, 0]);
    const weatherObjectTops = finishBuild(buildWeatherObjectTops([wall], span, { isTransparent: () => false }));
    const map = { ...terrain.mapManager.visibleMaps[0], weatherObjectTops };
    const host = { ...terrain, mapManager: { ...terrain.mapManager, visibleMaps: [map] } };
    const ground = new WeatherGround();
    for (let now = 0; now <= 16_000; now += 500) ground.update(host, snowfall, now);
    const againstWall = coverage(ground, 2.125, 0.625, 1);
    const farFromWall = coverage(ground, 2.875, 0.125, 1);
    assert.ok(againstWall >= 1.5 * farFromWall && againstWall >= 14, `against wall: ${againstWall}, far: ${farFromWall}`);
});

test("streamed and newly loaded ground replays snowfall only during the observed storm", () => {
    const host = testTerrain();
    const maps = host.mapManager.visibleMaps;
    const resident = new WeatherGround();
    const returning = new WeatherGround();
    const streamed = new WeatherGround();
    returning.update(host, snowfall, 0);
    for (let now = 0; now < 80_000; now += 500) {
        resident.update(host, snowfall, now);
        host.mapManager.visibleMaps = [];
        returning.update(host, snowfall, now);
        streamed.update(host, snowfall, now);
        host.mapManager.visibleMaps = maps;
    }
    for (const ground of [resident, returning, streamed]) ground.update(host, snowfall, 80_000);
    const present = coverage(resident, 6.5, 0.5, 1);
    assert.ok(present > 55);
    for (const ground of [returning, streamed]) {
        const restored = coverage(ground, 6.5, 0.5, 1);
        assert.ok(Math.abs(restored - present) <= 12, `visible: ${present}, restored: ${restored}`);
    }

    const clear = { ...snowfall, kind: "Clear", snow: 0, temperature: 13 } satisfies AtmosphereFrame;
    streamed.update(host, clear, 80_500);
    streamed.update(host, clear, 81_000);
    streamed.update(host, snowfall, 86_481_000);
    assert.equal(coverage(streamed, 6.5, 0.5, 1), 0);
});

test("streamed ground reaches the same wetness as loaded ground in steady drizzle", () => {
    const host = testTerrain();
    const maps = host.mapManager.visibleMaps;
    const resident = new WeatherGround();
    const streamed = new WeatherGround();
    const drizzle = { ...snowfall, kind: "Drizzle", rain: 0.22, snow: 0, temperature: 20 } satisfies AtmosphereFrame;

    for (let now = 0; now < 90_000; now += 500) {
        resident.update(host, drizzle, now);
        host.mapManager.visibleMaps = [];
        streamed.update(host, drizzle, now);
        host.mapManager.visibleMaps = maps;
    }
    for (const ground of [resident, streamed]) ground.update(host, drizzle, 90_000);
    const present = coverage(resident, 6.5, 0.5, 0);
    const restored = coverage(streamed, 6.5, 0.5, 0);
    assert.ok(present > 80);
    assert.ok(Math.abs(restored - present) <= 4, `resident: ${present}, streamed: ${restored}`);
});

test("newly streamed snow melts across gaps in the regional weather history", () => {
    const host = testTerrain();
    const maps = host.mapManager.visibleMaps;
    const resident = new WeatherGround();
    const streamed = new WeatherGround();
    const clear = { ...snowfall, kind: "Clear", snow: 0, temperature: 18 } satisfies AtmosphereFrame;

    for (let now = 0; now <= 30_000; now += 500) {
        resident.update(host, snowfall, now);
        host.mapManager.visibleMaps = [];
        streamed.update(host, snowfall, now);
        host.mapManager.visibleMaps = maps;
    }
    assert.ok(coverage(resident, 6.5, 0.5, 1) > 20);

    host.playerPosUni[0] += 512;
    host.mapManager.visibleMaps = [];
    for (const ground of [resident, streamed]) ground.update(host, clear, 30_500);

    host.playerPosUni[0] -= 512;
    host.mapManager.visibleMaps = maps;
    resident.update(host, clear, 640_000);
    host.mapManager.visibleMaps = [];
    streamed.update(host, clear, 640_000);
    for (let now = 640_500; now < 648_000; now += 500) {
        host.mapManager.visibleMaps = maps;
        resident.update(host, snowfall, now);
        host.mapManager.visibleMaps = [];
        streamed.update(host, snowfall, now);
    }
    host.mapManager.visibleMaps = maps;
    for (const ground of [resident, streamed]) ground.update(host, clear, 648_000);
    const present = coverage(resident, 6.5, 0.5, 1);
    const restored = coverage(streamed, 6.5, 0.5, 1);
    assert.ok(present > 0);
    assert.ok(Math.abs(restored - present) <= 4, `resident: ${present}, streamed: ${restored}`);
});

test("a known local sandstorm continues while travelling until its forecast can change", () => {
    const terrain = testTerrain();
    const host = {
        ...terrain,
        osrsClient: {
            ...terrain.osrsClient,
            clientPlugins: { realWeather: () => unrestricted },
        },
    };
    const map = host.mapManager.visibleMaps[0];
    const weatherObjectTops = finishBuild(buildWeatherObjectTops([face(1, -64)], span, { isTransparent: () => false }));
    const maps = [{ ...map, weatherObjectTops }];
    const location = host.playerPosUni[0];
    const ground = new WeatherGround();
    const sandstorm = { ...snowfall, kind: "Sandstorm", snow: 0, dust: 1, groundForecastEnd: 29_000 } satisfies AtmosphereFrame;
    const clear = { ...snowfall, kind: "Clear", snow: 0 } satisfies AtmosphereFrame;
    host.mapManager.visibleMaps = maps;
    ground.update(host, sandstorm, 0);
    host.playerPosUni[0] = location + 512;
    host.mapManager.visibleMaps = [];
    for (let now = 500; now < 16_000; now += 500) ground.update(host, clear, now);
    assert.ok(ground.hasSandHistory(16_000));
    host.playerPosUni[0] = location;
    host.mapManager.visibleMaps = maps;
    ground.update(host, sandstorm, 16_000);
    const drift = coverage(ground, 2.125, 0.375, 3) - WEATHER_LAND_COVERAGE;
    assert.ok(drift > 50, `restored drift: ${drift}`);

    host.playerPosUni[0] = location + 512;
    host.mapManager.visibleMaps = [];
    for (let now = 16_500; now < 88_000; now += 500) ground.update(host, clear, now);
    host.playerPosUni[0] = location;
    host.mapManager.visibleMaps = maps;
    ground.update(host, clear, 88_000);
    const remainder = coverage(ground, 2.125, 0.375, 3) - WEATHER_LAND_COVERAGE;
    assert.ok(remainder > 0 && remainder < drift * 0.35, `expired drift: ${remainder}`);
});

function climateDistance(ground: WeatherGround, x: number, z: number, channel = 0): number {
    if (ground.climate.mode === WeatherClimateMode.Unrestricted) return 1;
    const offset = WEATHER_CLIMATE_RADIUS - WEATHER_GROUND_SIZE / 2;
    const gridX = x - ground.originX + offset, gridZ = z - ground.originZ + offset;
    const col = Math.floor(gridX), row = Math.floor(gridZ);
    const fx = gridX - col, fz = gridZ - row;
    const sample = (dx: number, dz: number) => ground.climate.data[
        ((row + dz) * WEATHER_CLIMATE_SIZE + col + dx) * WEATHER_CLIMATE_CHANNELS + channel] / 255;
    return (sample(0, 0) * (1 - fx) + sample(1, 0) * fx) * (1 - fz) + (sample(0, 1) * (1 - fx) + sample(1, 1) * fx) * fz;
}

test("snow and sand follow the toll gate boundary for streamed terrain and object tops", () => {
    const worldX = 3260;
    const worldZ = 3227;
    const westernTile = 3267;
    const easternTile = 3268;
    const cases = [
        { frame: snowfall, allowed: westernTile, blocked: easternTile, groundChannel: 1, objectChannel: 0 },
        {
            frame: { ...snowfall, kind: "Sandstorm", climate: "desert", snow: 0, dust: 1 } satisfies AtmosphereFrame,
            allowed: easternTile, blocked: westernTile, groundChannel: 3, objectChannel: 1,
        },
    ];
    const weatherObjectTops = finishBuild(buildWeatherObjectTops([
        face(westernTile - worldX, -64), face(easternTile - worldX, -64),
    ], span, { isTransparent: () => false }));
    for (const { frame, allowed, blocked, groundChannel, objectChannel } of cases) {
        const terrain = testTerrain();
        let regionalLogic = true;
        const map = {
            ...terrain.mapManager.visibleMaps[0],
            getRenderBaseWorldX: () => worldX,
            getRenderBaseWorldY: () => worldZ,
            weatherObjectTops,
        };
        const host = {
            ...terrain,
            playerPosUni: [blocked + 0.5, worldZ + 0.5],
            osrsClient: {
                ...terrain.osrsClient,
                clientPlugins: {
                    realWeather: () => ({ previewWeather: frame.kind, weather: true, reducedEffects: false, regionalLogic }),
                },
            },
        };
        const ground = new WeatherGround();
        const objectAmount = (x: number) => {
            const row = WEATHER_DEPOSITION_LAYER + worldZ - ground.originZ;
            const col = x - ground.originX;
            return ground.data[(row * WEATHER_GROUND_SIZE + col) * 4 + objectChannel];
        };
        const baseline = groundChannel === 3 ? WEATHER_LAND_COVERAGE : 0;
        const groundAmount = (x: number) => coverage(ground, x - origin + 0.125, worldZ - origin + 0.375, groundChannel);
        const localFallback = {
            ...frame, kind: "Clear", snow: 0, dust: 0, climate: objectChannel === 0 ? "desert" : "temperate",
        } satisfies AtmosphereFrame;

        host.mapManager.visibleMaps = [];
        for (let now = 0; now < 8_000; now += 500) ground.update(host, localFallback, now);
        const streamedDistance = climateDistance(ground, allowed + 0.5, worldZ + 0.5, objectChannel);
        assert.ok(streamedDistance > 0 && streamedDistance < 1, "the climate fade exists before terrain is streamed");
        host.mapManager.visibleMaps = [map];
        regionalLogic = false;
        ground.update(host, frame, 8_000);
        assert.ok(groundAmount(allowed) > baseline && objectAmount(allowed) > 0, frame.kind);
        assert.equal(groundAmount(blocked), baseline, frame.kind);
        assert.equal(objectAmount(blocked), 0, frame.kind);
        assert.equal(ground.climate.mode, WeatherClimateMode.Unrestricted);
        assert.equal(climateDistance(ground, blocked + 0.5, worldZ + 0.5, objectChannel), 1);

        for (let now = 8_500; now <= 16_000; now += 500) ground.update(host, frame, now);
        assert.ok(groundAmount(blocked) > baseline && objectAmount(blocked) > 0, frame.kind);

        regionalLogic = true;
        ground.update(host, localFallback, 16_001);
        assert.ok(groundAmount(allowed) > baseline && objectAmount(allowed) > 0, frame.kind);
        assert.equal(groundAmount(blocked), baseline, frame.kind);
        assert.equal(objectAmount(blocked), 0, frame.kind);
        assert.equal(ground.climate.mode, WeatherClimateMode.Regional);
        assert.equal(climateDistance(ground, blocked + 0.25, worldZ + 0.5, objectChannel), 0);
        assert.equal(climateDistance(ground, allowed + 0.5, worldZ + 0.5, objectChannel), streamedDistance);
        assert.equal(climateDistance(ground, 3268, worldZ + 0.5, objectChannel), 0);
        const snowTransition = [3267.5, 3261.5, 3254.5, 3241.5].map(x => climateDistance(ground, x, worldZ + 0.5));
        assert.ok(snowTransition[0] > 0 && snowTransition[0] < snowTransition[1] && snowTransition[1] < snowTransition[2]);
        assert.equal(snowTransition[3], 1);

        // Move the boundary out of the local atlas, as happens when the same scenery is drawn in the distance.
        host.playerPosUni[0] -= 80;
        host.mapManager.visibleMaps = [];
        ground.update(host, localFallback, 16_501);
        assert.ok(westernTile >= ground.originX + WEATHER_GROUND_SIZE);
        assert.deepEqual([3267.5, 3261.5, 3254.5, 3241.5].map(x => climateDistance(ground, x, worldZ + 0.5)), snowTransition);
        assert.equal(climateDistance(ground, easternTile + 0.25, worldZ + 0.5), 0);
    }
});

test("climate distance follows rotated instance tiles and the active source plane", () => {
    const templates = createEmptyTemplateChunks();
    templates[0][0][0] = packTemplateChunk(0, 3264 / 8, 3224 / 8, 1);
    templates[1][0][0] = packTemplateChunk(0, origin / 8, origin / 8, 0);
    let plane = 0;
    const host = {
        ...testTerrain(),
        instanceActive: true,
        instanceTemplateChunks: templates,
        instanceRegionX: origin / 8 + 6,
        instanceRegionY: origin / 8 + 6,
        getPlayerRawPlane: () => plane,
    };
    const ground = new WeatherGround();
    ground.update(host, snowfall, 0);
    assert.equal(ground.climate.mode, WeatherClimateMode.Instance);
    assert.equal(climateDistance(ground, origin + 4.5, origin + 3.75), 0, "the rotated desert tiles prohibit snow");
    const temperate = climateDistance(ground, origin + 4.5, origin + 4.25);
    assert.ok(temperate > 0 && temperate < 1);

    plane = 1;
    ground.update(host, snowfall, 1);
    assert.equal(climateDistance(ground, origin + 4.5, origin + 3.75), 1);
});

test("a manual blizzard reaches new regions and leaves reduced depth on paving", () => {
    const host = testTerrain();
    const map = host.mapManager.visibleMaps[0];
    const ground = new WeatherGround();
    const direction = 512;
    const options = { weather: true, reducedEffects: false, previewWeather: "Blizzard" } as const;
    const weatherHost = { ...host, osrsClient: { ...host.osrsClient, clientPlugins: { realWeather: () => options } } };
    const blizzard = { ...snowfall, kind: "Blizzard" } satisfies AtmosphereFrame;
    for (let now = 0; now < MATURE_SNOW_AT; now += 500) ground.update(weatherHost, blizzard, now);
    host.playerPosUni[0] += direction;
    host.mapManager.visibleMaps = [{
        ...map,
        getRenderBaseWorldX: () => origin + direction,
        getGroundMaterial: (plane, x) => plane ? HdGroundMaterial.NONE
            : x < 3 ? HdGroundMaterial.GRASS : x < 6 ? HdGroundMaterial.DIRT : HdGroundMaterial.PAVING,
    }];
    ground.update(weatherHost, blizzard, MATURE_SNOW_AT);
    const grass = coverage(ground, direction + 1.5, 4.5, 1);
    const soil = coverage(ground, direction + 5.5, 4.5, 1);
    const paved = coverage(ground, direction + 7.5, 4.5, 1);
    assert.ok(grass > 120 && soil === grass, `grass: ${grass}, soil: ${soil}`);
    assert.ok(paved > grass * 0.75 && paved < grass * 0.87, `grass: ${grass}, paving: ${paved}`);
});

test("a dusting cannot hold the same proportional footfall as settled snow", () => {
    const terrain = testTerrain();
    const ground = new WeatherGround();
    let x = 1.5;
    const host = {
        ...terrain,
        osrsClient: {
            ...terrain.osrsClient,
            playerEcs: {
                getAllActiveIndices: () => [0].values(),
                getServerIdForIndex: () => 1,
                getWorldViewId: () => -1,
                getIsHidden: () => false,
                getX: () => (origin + x) * 128,
                getY: () => (origin + 5.5) * 128,
                getLevel: () => 0,
            },
        },
    };
    ground.update(host, snowfall, 0);
    let now = 500;
    for (; coverage(ground, x, 5.5, 1) < 22 && now <= 60_000; now += 500) {
        ground.update(host, snowfall, now);
    }
    const depth = coverage(ground, x, 5.5, 1);
    assert.ok(depth >= 22 && depth <= 24);
    x += 0.20;
    ground.update(host, snowfall, now);
    assert.ok(nearbyFootprint(ground, 1.625, 5.5) <= depth * 0.18);
});

test("streamed thundersnow settles deeper than heavy snow and shallower than a blizzard", () => {
    const depthAfter = (kind: "Heavy snow" | "Thundersnow" | "Blizzard") => {
        const terrain = testTerrain();
        const maps = terrain.mapManager.visibleMaps;
        const host = {
            ...terrain,
            osrsClient: {
                ...terrain.osrsClient,
                clientPlugins: { realWeather: () => ({ ...unrestricted, previewWeather: kind }) },
            },
        };
        const ground = new WeatherGround();
        const frame = { ...snowfall, kind } satisfies AtmosphereFrame;
        const end = 600_000;
        host.mapManager.visibleMaps = [];
        for (let now = 0; now < end; now += 500) ground.update(host, frame, now);
        host.mapManager.visibleMaps = maps;
        ground.update(host, frame, end);
        return coverage(ground, 6.5, 4.5, 1);
    };
    const heavy = depthAfter("Heavy snow");
    const thundersnow = depthAfter("Thundersnow");
    const blizzard = depthAfter("Blizzard");
    assert.ok(thundersnow >= heavy * 1.35 && thundersnow <= heavy * 1.55);
    assert.ok(blizzard > thundersnow);
});

test("deep blizzard tracks stretch behind the foot and refill at the bare-ground snowfall rate", () => {
    const terrain = testTerrain();
    const weatherObjectTops = finishBuild(buildWeatherObjectTops([face(0, -64)], span, { isTransparent: () => false }));
    const map = { ...terrain.mapManager.visibleMaps[0], weatherObjectTops };
    let playerX = 1.5;
    const host = {
        ...terrain,
        mapManager: { ...terrain.mapManager, visibleMaps: [map] },
        osrsClient: {
            ...terrain.osrsClient,
            playerEcs: {
                getAllActiveIndices: () => [0, 1].values(),
                getServerIdForIndex: (index: number) => index + 1,
                getWorldViewId: () => -1,
                getIsHidden: () => false,
                getX: (index: number) => (origin + playerX + index * 4) * 128,
                getY: () => (origin + 0.5) * 128,
                getLevel: () => 0,
            },
        },
    };
    const blizzard = { ...snowfall, kind: "Blizzard" } satisfies AtmosphereFrame;
    const ordinary = new WeatherGround(), deep = new WeatherGround();
    const until = 600_000;
    for (let now = 0; now <= until; now += 500) {
        ordinary.update(host, snowfall, now);
        deep.update(host, blizzard, now);
    }
    assert.ok(coverage(deep, 1.625, 0.5, 1) > coverage(ordinary, 1.625, 0.5, 1) * 1.75);
    playerX += 0.20;
    ordinary.update(host, snowfall, until + 50);
    deep.update(host, blizzard, until + 50);
    const behind = (ground: WeatherGround) => {
        let amount = 0;
        for (const x of [1.1875, 1.3125, 1.4375]) {
            for (const z of [0.1875, 0.3125, 0.4375, 0.5625, 0.6875]) {
                amount += displacement(ground, x, z);
            }
        }
        return amount;
    };
    assert.ok(behind(deep) > behind(ordinary) + 35);

    const spots = [1.625, 5.625];
    const before = spots.map(x => nearbyFootprint(deep, x, 0.5));
    assert.ok(before.every(depth => depth > 30), "both the sheltered edge and open ground hold footprints");
    const bare = new WeatherGround();
    const bareHost = { ...terrain, mapManager: host.mapManager };
    bare.update(bareHost, blizzard, until);
    const initial = spots.map(x => coverage(bare, x, 0.5, 1));
    for (let now = until + 500; now <= until + 10_000; now += 500) {
        deep.update(host, blizzard, now);
        bare.update(bareHost, blizzard, now);
    }
    for (let i = 0; i < spots.length; i++) {
        const refilled = before[i] - nearbyFootprint(deep, spots[i], 0.5);
        const accumulated = coverage(bare, spots[i], 0.5, 1) - initial[i];
        assert.ok(accumulated > 4 && Math.abs(refilled - accumulated) <= 4,
            `x: ${spots[i]}, refill: ${refilled}, accumulation: ${accumulated}`);
    }
});

test("sandstorm deposits taper within two tiles and only storms feed runoff", () => {
    const terrain = testTerrain();
    const weatherObjectTops = finishBuild(buildWeatherObjectTops([face(1, -64), face(12, -32, true)], span,
        { isTransparent: () => false }));
    const map = { ...terrain.mapManager.visibleMaps[0], weatherObjectTops };
    const host = {
        ...terrain,
        mapManager: { ...terrain.mapManager, visibleMaps: [map] },
        osrsClient: {
            ...terrain.osrsClient,
            clientPlugins: { realWeather: () => unrestricted },
        },
    };
    const ground = new WeatherGround();
    const sandstorm = { ...snowfall, kind: "Sandstorm", climate: "desert", snow: 0, dust: 1 } satisfies AtmosphereFrame;
    for (let now = 0; now <= 19_000; now += 500) ground.update(host, sandstorm, now);
    const close = coverage(ground, 2.125, 0.375, 3);
    const farther = coverage(ground, 3.125, 0.375, 3);
    assert.ok(ground.objectSand > 0.35, "exposed scenery collects a shallow sand deposit");
    assert.ok(ground.sandActive && close > farther && farther > WEATHER_LAND_COVERAGE);
    assert.ok(coverage(ground, 4.125, 0.375, 3) <= WEATHER_LAND_COVERAGE);
    assert.ok(coverage(ground, 12.875, 0.375, 3) <= WEATHER_LAND_COVERAGE, "water does not collect sand at its edge");
    assert.equal(coverage(ground, 2.125, 0.375, 1), 0);
    assert.equal(weatherGroundRunoff({ ...snowfall, kind: "Storm", rain: 0.8 }), 0.8);
    assert.equal(weatherGroundRunoff({ ...snowfall, kind: "Thunderstorm", rain: 1 }), 1);
    assert.equal(weatherGroundRunoff({ ...snowfall, kind: "Hurricane", rain: 1 }), 1);
    assert.equal(weatherGroundRunoff({ ...snowfall, kind: "Rain", rain: 1 }), 0);
    assert.equal(weatherGroundRunoff({ ...snowfall, kind: "Storm", surface: false, rain: 1 }), 0);
});

test("static scenery weather uses only exposed object tops and excludes water", () => {
    const tops = finishBuild(buildWeatherObjectTops([
        face(0, -20), face(0, -64),
        face(1, -48), face(1, -64, true),
        face(2, -32), face(2, -64, false, true),
        face(3, 0),
    ], span, { isTransparent: () => false }));
    const at = (x: number) => {
        const foundAt = tops.cells.indexOf(x * OBJECT_TOP_RESOLUTION + tops.width + 1);
        return foundAt < 0 ? undefined : Array.from(tops.samples.subarray(foundAt * 4, foundAt * 4 + 4));
    };
    assert.deepEqual(at(0)?.map(value => value + 0), [-0.5, 0, 0, 1]);
    assert.equal(at(1)?.[3], -1);
    assert.equal(at(2), undefined);
    assert.equal(at(3)?.[3], 1);

    const ground = new WeatherGround();
    const host = testTerrain();
    const covered = {
        ...host.mapManager.visibleMaps[0], weatherObjectTops: tops,
        getGroundMaterial: () => HdGroundMaterial.CARPET,
    };
    const objectHost = { ...host, mapManager: { ...host.mapManager, visibleMaps: [covered] } };
    matureSnow(ground, objectHost);
    assert.equal(coverage(ground, 0.375, 0.375, 1), 0);
    assert.ok(ground.active && ground.objectTopsActive && ground.objectSnow > 0.6);
    const revision = ground.objectRevision;
    ground.update(objectHost, snowfall, MATURE_SNOW_AT + 250);
    assert.equal(ground.objectRevision, revision);
});

test("canopy snow reaches upper cutout foliage while leaving the trunk and unrelated cutouts clear", () => {
    const make = (x: number, weatherCanopy: boolean) => ({
        sceneX: x * 128, sceneZ: 0, sceneHeight: 0, heightOffset: 0, weatherCanopy,
        model: {
            verticesCount: 6,
            verticesX: Int32Array.of(0, 128, 0, 128, 256, 128),
            verticesY: Int32Array.of(-210, -210, -210, -10, -10, -10),
            verticesZ: Int32Array.of(0, 0, 128, 0, 0, 128),
            faceCount: 2,
            indices1: Int32Array.of(0, 3),
            indices2: Int32Array.of(2, 4),
            indices3: Int32Array.of(1, 5),
            faceColors3: Int32Array.of(0, 0),
            faceTextures: Int32Array.of(9, 9),
        },
    } as SceneModel);
    const tops = finishBuild(buildWeatherObjectTops([make(0, true), make(3, false)], span,
        { isTransparent: () => true }));
    const at = (x: number) => {
        const index = tops.cells.indexOf(tops.width + x * OBJECT_TOP_RESOLUTION + 1);
        return index < 0 ? 0 : tops.samples[index * 4 + 3];
    };
    assert.ok(at(0) > 0.5);
    assert.equal(at(1), 0);
    assert.equal(at(3), 0);
});

test("a shaped pool only masks the water portion of its terrain tile", () => {
    const scene = new Scene(Scene.MAX_LEVELS, span, span);
    scene.newTileModel(0, 4, 3, { faces: [terrainTriangle(4, 3, 0, 1)] } as SceneTileModel);
    const tops = finishBuild(buildWeatherObjectTops([], span, { isTransparent: () => false }, { scene, border: 0, maxLevel: 0 }));
    assert.equal(tops.terrainWaterTiles[3 * span + 4], 1);
    const stride = OBJECT_TOP_RESOLUTION;
    const wet = 3 * stride * tops.width + 4 * stride;
    const dry = (4 * stride - 1) * tops.width + 5 * stride - 1;
    assert.equal(tops.samples[tops.cells.indexOf(wet) * 4 + 3], -1);
    assert.equal(tops.cells.includes(dry), false);

    const ground = new WeatherGround();
    const host = testTerrain();
    const map = { ...host.mapManager.visibleMaps[0], weatherObjectTops: tops };
    const poolHost = { ...host, mapManager: { ...host.mapManager, visibleMaps: [map] } };
    matureSnow(ground, poolHost);
    assert.ok(coverage(ground, 4.875, 3.875, 1) > 140);
});

function terrainTriangle(x: number, z: number, y: number, textureId = -1): SceneTileModel["faces"][number] {
    const at = (dx: number, dz: number) => ({ x: (x + dx) * 128, y, z: (z + dz) * 128, hsl: 0, u: 0, v: 0, textureId });
    return { isOverlay: true, vertices: [at(0, 0), at(1, 0), at(0, 1)] };
}

test("ground weather uses the visible floor beneath a picking-only upper overlay", () => {
    const x = 7, z = 6;
    const scene = new Scene(Scene.MAX_LEVELS, span, span);
    scene.newTileModel(0, x, z, { faces: [terrainTriangle(x, z, 0)] } as SceneTileModel);
    scene.newTileModel(1, x, z, { faces: [], hiddenFaces: [terrainTriangle(x, z, -240)] } as SceneTileModel);
    scene.tileRenderFlags[1][x][z] = TILE_FLAG_FORCE_LOWEST_PLANE;
    const tops = finishBuild(buildWeatherObjectTops([], span, { isTransparent: () => false }, { scene, border: 0, maxLevel: 0 }));
    assert.equal(tops.terrainSurfacePlanes?.[z * span + x], 0b0001);

    const ground = new WeatherGround();
    const host = testTerrain();
    const map = { ...host.mapManager.visibleMaps[0], weatherObjectTops: tops };
    map.tileOverlays[1] = Array.from({ length: span }, () => new Int16Array(span));
    map.tileOverlays[1][x][z] = 136;
    map.heightMapData.fill(30, span ** 2, 2 * span ** 2);
    const surfaceHost = { ...host, mapManager: { ...host.mapManager, visibleMaps: [map] } };
    matureSnow(ground, surfaceHost);
    const tile = ((origin + z - ground.originZ) * WEATHER_GROUND_SIZE + origin + x - ground.originX) * 4;
    assert.equal(ground.data[tile] + 0, 0);
    assert.ok(coverage(ground, x + 0.25, z + 0.25, 1) > 140);
});

test("a partial upper plane leaves weather on the exposed half of the ground tile", () => {
    const x = 7, z = 6;
    const scene = new Scene(Scene.MAX_LEVELS, span, span);
    const base = terrainTriangle(x, z, 0);
    const [a, b, c] = base.vertices;
    const otherHalf = { ...base, vertices: [b, { ...a, x: b.x, z: c.z }, c] };
    scene.newTileModel(0, x, z, { faces: [base, otherHalf] } as SceneTileModel);
    scene.newTileModel(1, x, z, { faces: [terrainTriangle(x, z, -240)] } as SceneTileModel);
    const tops = finishBuild(buildWeatherObjectTops([], span, { isTransparent: () => false }, { scene, border: 0, maxLevel: 1 }));
    assert.equal(tops.terrainSurfacePlanes?.[z * span + x], 0b0011);

    const ground = new WeatherGround();
    const host = testTerrain();
    const map = { ...host.mapManager.visibleMaps[0], weatherObjectTops: tops };
    map.getGroundMaterial = (plane) => plane <= 1 ? HdGroundMaterial.COBBLE : HdGroundMaterial.NONE;
    map.heightMapData.fill(30, span ** 2, 2 * span ** 2);
    matureSnow(ground, { ...host, mapManager: { ...host.mapManager, visibleMaps: [map] } });
    const tile = ((origin + z - ground.originZ) * WEATHER_GROUND_SIZE + origin + x - ground.originX) * 4;
    assert.equal(ground.data[tile] + 0, 0, "coverage uses the visible lower floor on the open half");
    assert.equal(ground.data[tile + WEATHER_GROUND_SIZE ** 2 * 4], -1.875, "the upper terrace can also hold snow");
    assert.ok(coverage(ground, x + 0.75, z + 0.75, 1) > 120);
});

test("stacked diagonal terraces and roof flags leave the uncovered corner of the floor exposed", () => {
    const x = 7, z = 6;
    const scene = new Scene(Scene.MAX_LEVELS, span, span);
    const groundFace = terrainTriangle(x, z, 0);
    const [a, b, c] = groundFace.vertices;
    const opposite = { ...groundFace, vertices: [b, { ...a, x: b.x, z: c.z }, c] };
    scene.newTileModel(0, x, z, { faces: [groundFace, opposite] } as SceneTileModel);
    scene.newTileModel(1, x, z, { faces: [terrainTriangle(x, z, -240)] } as SceneTileModel);
    scene.newTileModel(2, x, z, { faces: [terrainTriangle(x, z, -480)] } as SceneTileModel);
    scene.tileRenderFlags[0][x][z] = TILE_FLAG_UNDER_ROOF;
    scene.tileRenderFlags[1][x][z] = TILE_FLAG_UNDER_ROOF;
    scene.newTileModel(0, x + 1, z, { faces: [terrainTriangle(x + 1, z, 0)] } as SceneTileModel);
    scene.tileRenderFlags[1][x + 1][z] = TILE_FLAG_UNDER_ROOF;
    scene.newTileModel(0, x + 2, z, { faces: [terrainTriangle(x + 2, z, 0)] } as SceneTileModel);
    const awning = face(x + 2, -128);
    awning.sceneZ = z * 128;
    awning.doubleSided = true;
    awning.model.verticesY[1] -= 48;
    const tops = finishBuild(buildWeatherObjectTops([awning], span, { isTransparent: () => false },
        { scene, border: 0, maxLevel: 2 }));

    const ground = new WeatherGround();
    const terrain = testTerrain();
    const map = { ...terrain.mapManager.visibleMaps[0], weatherObjectTops: tops };
    map.getGroundMaterial = (plane) => plane <= 2 ? HdGroundMaterial.COBBLE : HdGroundMaterial.NONE;
    map.getTileRenderFlag = (plane, x, z) => scene.tileRenderFlags[plane][x][z];
    map.heightMapData.fill(30, span ** 2, 2 * span ** 2);
    map.heightMapData.fill(60, 2 * span ** 2, 3 * span ** 2);
    matureSnow(ground, { ...terrain, mapManager: { ...terrain.mapManager, visibleMaps: [map] } });
    const tile = ((origin + z - ground.originZ) * WEATHER_GROUND_SIZE + origin + x - ground.originX) * 4;
    const masks = WEATHER_SHELTER_MASK_LAYER * WEATHER_GROUND_SIZE * 4;
    const deposition = WEATHER_DEPOSITION_LAYER * WEATHER_GROUND_SIZE * 4;
    const layerSize = WEATHER_GROUND_SIZE ** 2 * 4;
    assert.equal(ground.data[tile] + 0, 0, "the uncovered corner uses the lower floor height");
    assert.equal(ground.data[tile + layerSize], -1.875, "the middle storey retains its own height");
    assert.equal(ground.data[tile + 2 * layerSize], -3.75, "the upper storey retains its own height");
    assert.equal(ground.data[deposition + tile + 3], 0b0101, "only the exposed floors can render buildup");
    assert.equal(ground.data[masks + tile], 0x137f, "the diagonal roof occludes only its projected cells");
    assert.equal(ground.data[tile + 4] + 0, 0, "a roof flag on an empty upper plane cannot shelter the ground below");
    assert.equal(ground.data[masks + tile + 4], 0);
    assert.equal(ground.data[masks + tile + 8], 0x137f, "the same mask represents a sloped roof model");
    assert.ok(coverage(ground, x + 0.875, z + 0.875, 1) > 120);
});

test("a roof that Hide roofs leaves standing still shelters the floors under it", () => {
    // 1815,3079 in Civitas illa Fortis: a roof on plane 2 flagged to show from below culls with the
    // ground, which says nothing about how high it is.
    const x = 7, z = 6;
    const scene = new Scene(Scene.MAX_LEVELS, span, span);
    for (const plane of [0, 1]) scene.newTileModel(plane, x, z, { faces: [terrainTriangle(x, z, -240 * plane)] } as SceneTileModel);
    const cover = (planeCullLevel: number) => {
        const roof = Object.assign(face(x, -480), { level: 2, planeCullLevel, doubleSided: true, sceneZ: z * 128 });
        const tops = finishBuild(buildWeatherObjectTops([roof], span, { isTransparent: () => false }, { scene, border: 0, maxLevel: 1 }));
        return [0, 1, 2, 3].map((plane) => tops.sceneryRoofCoverage![plane * span ** 2 + z * span + x]);
    };
    assert.ok(cover(2)[0] > 0 && cover(2)[1] > 0);
    assert.deepEqual(cover(0), cover(2));
});

test("roof edges retain sheltered ground heights separately from the roof's snow", () => {
    const terrain = testTerrain();
    const x = 7, z = 6;
    const scene = new Scene(Scene.MAX_LEVELS, span, span);
    for (const [plane, tx, tz, y] of [[0, x, z, 0], [0, x + 1, z, 0], [2, x, z, -480]]) {
        const first = terrainTriangle(tx, tz, y);
        const [a, b, c] = first.vertices;
        scene.newTileModel(plane, tx, tz, { faces: [first,
            { ...first, vertices: [b, { ...a, x: b.x, z: c.z }, c] }] } as SceneTileModel);
    }
    // A facade covers one side of the room. The opposite side is an open passage.
    const wall = face(x + 1, 0);
    wall.sceneZ = z * 128;
    wall.model.verticesX = Int32Array.of(0, 0, 0);
    wall.model.verticesY = Int32Array.of(0, -128, 0);
    wall.model.verticesZ = Int32Array.of(0, 0, 128);
    const build = (maxLevel: number) => finishBuild(buildWeatherObjectTops([wall], span, { isTransparent: () => false },
        { scene, border: 0, maxLevel }));
    const map = {
        ...terrain.mapManager.visibleMaps[0],
        weatherObjectTops: build(2),
        getGroundMaterial: (plane: number) => plane === 0 || plane === 2 ? HdGroundMaterial.COBBLE : HdGroundMaterial.NONE,
        getTileRenderFlag: (plane: number, i: number, j: number) => plane === 0 && i === x && j === z ? TILE_FLAG_UNDER_ROOF : 0,
    };
    map.heightMapData.fill(60, 2 * span ** 2, 3 * span ** 2);
    const ground = new WeatherGround();
    const host = { ...terrain, mapManager: { ...terrain.mapManager, visibleMaps: [map] } };
    for (let now = 0; now <= 20_000; now += 500) ground.update(host, snowfall, now);
    const tile = ((origin + z - ground.originZ) * WEATHER_GROUND_SIZE + origin + x - ground.originX) * 4;
    const deposition = WEATHER_DEPOSITION_LAYER * WEATHER_GROUND_SIZE * 4;
    const masks = WEATHER_SHELTER_MASK_LAYER * WEATHER_GROUND_SIZE * 4;
    assert.equal(ground.data[tile + 2 * WEATHER_GROUND_SIZE ** 2 * 4], -3.75, "the roof retains its own surface");
    assert.equal(ground.data[tile] + 0, 0, "the visible floor keeps its own height for the snow fade");
    assert.equal(ground.data[deposition + tile + 3] & 0xf, 0b0100, "buildup can reach the roof");
    assert.equal(ground.data[masks + tile + 4], 0, "outdoor land uses ordinary buildup");
    assert.equal(ground.data[masks + tile], WEATHER_FULL_SHELTER, "the upper ceiling shelters a passage across an empty storey");
    const walls = map.weatherObjectTops.terrainWallCoverage!;
    assert.ok(walls[z * span + x] > 0 && walls[z * span + x + 1] > 0, "the facade meets the floor on both sides of the tile boundary");
    assert.equal(walls[z * span + x] & 0x1111, 0, "the open side stays clear of wall markers");
    assert.equal(ground.shelter.hard[tile], WEATHER_FULL_SHELTER, "the sheltered interior rejects buildup");

    map.weatherObjectTops = build(0);
    ground.update(host, snowfall, 21_000);
    assert.equal(ground.data[deposition + tile + 3], 0, "hiding the roof doesn't expose the room");
    assert.equal(ground.data[masks + tile], WEATHER_FULL_SHELTER);
});

test("outdoor-connected eaves taper across the painted floor while a walled room stays dry", () => {
    const ground = new WeatherGround();
    const terrain = testTerrain();
    const x = 7, z = 6;
    const surfaces = new Uint8Array(span ** 2).fill(1);
    const roofs = new Uint16Array(span ** 2 * Scene.MAX_LEVELS);
    const walls = new Uint16Array(roofs.length);
    for (let row = z - 2; row <= z + 2; row++) {
        roofs[row * span + x] = 0xcccc;
        roofs[row * span + x + 1] = WEATHER_FULL_SHELTER;
        walls[row * span + x] = 0x8888;
        walls[row * span + x + 1] = 0x1111;
    }
    const map = {
        ...terrain.mapManager.visibleMaps[0],
        weatherObjectTops: { width: 0, cells: new Uint32Array(), samples: new Float32Array(),
            terrainWaterTiles: new Uint8Array(roofs.length), terrainSurfacePlanes: surfaces,
            terrainRoofCoverage: new Uint16Array(roofs.length), sceneryRoofCoverage: roofs, terrainWallCoverage: walls },
        getTileRenderFlag: (plane: number, i: number, j: number) => plane === 0 &&
            (i === x || i === x + 1) && Math.abs(j - z) <= 2 ? TILE_FLAG_UNDER_ROOF : 0,
    };
    const host = { ...terrain, mapManager: { ...terrain.mapManager, visibleMaps: [map] } };
    matureSnow(ground, host);
    const at = (dx: number) => {
        const col = Math.round((origin + x + dx - ground.originX) * WEATHER_SURFACE_RESOLUTION);
        const row = (origin + z - ground.originZ) * WEATHER_SURFACE_RESOLUTION;
        return ground.shelter.data[(row * WEATHER_SURFACE_SIZE + col) * 4];
    };
    const tile = (origin + z - ground.originZ) * WEATHER_GROUND_SIZE + origin + x - ground.originX;
    assert.ok(at(-0.75) > at(0) && at(0) > at(0.5) && at(0.5) > at(0.75));
    assert.ok(at(0.75) > 0 && coverage(ground, x + 0.75, z + 0.25, 1) > 80);
    assert.equal(ground.shelter.hard[tile * 4] & 0x4444, 0, "outside an eave the old conservative mask cannot cut away a full quarter tile");
    assert.equal(ground.shelter.hard[(tile + 1) * 4], WEATHER_FULL_SHELTER);
    assert.equal(at(1), 0, "the filtered fade reaches zero at the first dry cell without a fragment cutoff");
    assert.equal(at(1.25), 0, "both ends of the first interior cell are dry under linear filtering");

    const exposure = at(0.75);
    const atlasOrigin = ground.originX;
    host.playerPosUni[0] += 8;
    ground.update(host, snowfall, MATURE_SNOW_AT + 500);
    assert.equal(ground.originX, atlasOrigin, "ordinary sprinting does not rebase at each grid line");
    host.playerPosUni[0] += 8;
    ground.update(host, snowfall, MATURE_SNOW_AT + 1000);
    assert.notEqual(ground.originX, atlasOrigin);
    assert.equal(at(0.75), exposure, "the field keeps its world position across atlas recenters");

    roofs.fill(0);
    ground.update(host, snowfall, MATURE_SNOW_AT + 1500);
    assert.equal(at(0.75), 255, "with known geometry a roof visibility flag alone leaves no snow shadow");
    assert.equal(at(1.25), 255, "a roofless flagged floor also receives full exposure");
});

test("a roof across a map seam only tapers snow when the floors meet", () => {
    const ground = new WeatherGround();
    const terrain = testTerrain();
    const first = terrain.mapManager.visibleMaps[0];
    const roofs = new Uint16Array(span ** 2 * Scene.MAX_LEVELS);
    const surfaces = new Uint8Array(span ** 2).fill(1);
    for (let row = 0; row < span; row++) {
        roofs[row * span] = WEATHER_FULL_SHELTER;
        surfaces[row * span] |= 2;
    }
    const second = {
        ...first,
        id: 2,
        getRenderBaseWorldX: () => origin + span,
        heightMapData: new Int16Array(first.heightMapData.length),
        weatherObjectTops: { width: 0, cells: new Uint32Array(), samples: new Float32Array(),
            terrainWaterTiles: new Uint8Array(roofs.length), sceneryRoofCoverage: roofs, terrainSurfacePlanes: surfaces },
    };
    second.heightMapData.fill(60, span ** 2, 2 * span ** 2);
    const host = { ...terrain, mapManager: { ...terrain.mapManager, visibleMaps: [first, second] } };
    ground.update(host, snowfall, 0);
    const col = (origin + span - 0.25 - ground.originX) * WEATHER_SURFACE_RESOLUTION;
    const row = (origin + 8 - ground.originZ) * WEATHER_SURFACE_RESOLUTION;
    const index = (row * WEATHER_SURFACE_SIZE + col) * 4;
    const eave = (Math.floor(row / WEATHER_SURFACE_RESOLUTION) + WEATHER_DEPOSITION_LAYER) * WEATHER_GROUND_SIZE +
        Math.floor(col / WEATHER_SURFACE_RESOLUTION) + 1;
    assert.equal(ground.data[eave * 4 + 3], 0b0010, "the active floor under the upper storey owns ground tracks");
    assert.ok(ground.shelter.data[index] < 190, "a continuous floor carries the drift across the map seam");
    second.heightMapData.fill(-80);
    ground.update(host, snowfall, 500);
    assert.equal(ground.shelter.data[index], 255, "a roof above a floor on the other side of a step cannot shelter this ground");
});

test("raised one-sided decking shades the continuous ground as an eave even with a roof visibility flag", () => {
    const x = 7, z = 6;
    const scene = new Scene(Scene.MAX_LEVELS, span, span);
    for (let row = z - 2; row <= z + 2; row++) {
        for (let col = x - 2; col <= x + 2; col++) {
            const first = terrainTriangle(col, row, 0);
            const [a, b, c] = first.vertices;
            scene.newTileModel(0, col, row, { faces: [first,
                { ...first, vertices: [b, { ...a, x: b.x, z: c.z }, c] }] } as SceneTileModel);
        }
    }
    const deck = { ...face(x, -128), sceneZ: z * 128, level: 1, doubleSided: false };
    const opposite = { ...deck, model: { ...deck.model,
        verticesX: Int32Array.of(128, 128, 0), verticesZ: Int32Array.of(0, 128, 128) } };
    const tops = finishBuild(buildWeatherObjectTops([deck, opposite], span, { isTransparent: () => false },
        { scene, border: 0, maxLevel: 1 }));
    assert.equal(tops.sceneryOverhangCoverage?.[z * span + x], WEATHER_FULL_SHELTER);
    assert.equal(tops.sceneryRoofCoverage?.[z * span + x], 0, "deck cover is separate from a ceiling");

    const terrain = testTerrain();
    const map = {
        ...terrain.mapManager.visibleMaps[0], weatherObjectTops: tops,
        getTileRenderFlag: (plane: number, i: number, j: number) => plane === 0 && i === x && j === z ? TILE_FLAG_UNDER_ROOF : 0,
    };
    const ground = new WeatherGround();
    ground.update({ ...terrain, mapManager: { ...terrain.mapManager, visibleMaps: [map] } }, snowfall, 0);
    const col = origin + x - ground.originX, row = origin + z - ground.originZ;
    const cell = ((row * WEATHER_SURFACE_RESOLUTION + 2) * WEATHER_SURFACE_SIZE + col * WEATHER_SURFACE_RESOLUTION + 2) * 4;
    assert.equal(ground.shelter.hard[(row * WEATHER_GROUND_SIZE + col) * 4], 0, "a flagged deck still has outdoor access");
    assert.ok(ground.shelter.data[cell] > 0 && ground.shelter.data[cell] < 128, "the planks provide partial shelter");
});

test("translucent ripples identify untextured basin plates without masking adjacent stone", () => {
    const vertices = [
        [0, 8, 0], [128, 8, 0], [0, 8, 128], [128, 8, 128],
        [160, 8, 0], [288, 8, 0], [160, 8, 128],
        [0, -8, 128], [128, -8, 128], [0, -8, 256],
        [16, 7, 16], [32, 7, 16], [16, 7, 32], [32, 7, 32], [48, 7, 16],
    ];
    const faces = [
        [0, 1, 2], [1, 3, 2], [4, 5, 6], [7, 8, 9],
        [10, 11, 12], [11, 13, 12], [11, 14, 13],
    ];
    const fountain = {
        sceneX: 0, sceneZ: 0, sceneHeight: 0, heightOffset: 0,
        model: {
            verticesCount: vertices.length,
            faceCount: faces.length,
            faceColors1: Int32Array.from([35125, 35125, 35125, 10283, 38119, 38119, 38119]),
            faceColors3: new Int32Array(faces.length),
            faceAlphas: Int8Array.from([0, 0, 0, 0, -128, -128, -128]),
            verticesX: Int32Array.from(vertices, v => v[0]),
            verticesY: Int32Array.from(vertices, v => v[1]),
            verticesZ: Int32Array.from(vertices, v => v[2]),
            indices1: Int32Array.from(faces, f => f[0]),
            indices2: Int32Array.from(faces, f => f[1]),
            indices3: Int32Array.from(faces, f => f[2]),
        },
    } as SceneModel;
    const atlas = finishBuild(buildWeatherObjectTops([fountain], 3, { isTransparent: () => false }));
    const sample = (x: number, z: number) => {
        const cell = Math.floor(z * OBJECT_TOP_RESOLUTION) * atlas.width + Math.floor(x * OBJECT_TOP_RESOLUTION);
        return atlas.samples[atlas.cells.indexOf(cell) * 4 + 3];
    };
    assert.equal(sample(0.125, 0.125), -1);
    assert.equal(sample(0.875, 0.875), -1);
    assert.equal(sample(1.625, 0.375), 1);
    assert.equal(sample(0.375, 1.375), 1);
});

test("snow uses the broad crown of an upright prop even when a thin blade reaches higher", () => {
    // Duplicate crown and knee vertices mimic material seams on lit render models.
    const vertices = [
        [24, -100, 24], [75, -100, 24], [24, -100, 75],
        [76, -49, 35], [112, -49, 35], [112, -49, 64],
        [24, -100, 24], [33, -168, 33], [36, -168, 33], [33, -168, 36],
        [76, -49, 35], [24, 0, 24],
    ];
    const faces = [
        [0, 1, 2], [3, 4, 5], [6, 7, 8], [7, 8, 9], [0, 10, 11],
    ];
    const component = {
        sceneX: 0, sceneZ: 0, sceneHeight: 0, heightOffset: 0,
        model: {
            verticesCount: vertices.length,
            faceCount: faces.length,
            faceColors3: new Int32Array(faces.length),
            verticesX: Int32Array.from(vertices, v => v[0]),
            verticesY: Int32Array.from(vertices, v => v[1]),
            verticesZ: Int32Array.from(vertices, v => v[2]),
            indices1: Int32Array.from(faces, f => f[0]),
            indices2: Int32Array.from(faces, f => f[1]),
            indices3: Int32Array.from(faces, f => f[2]),
        },
    } as SceneModel;
    const atlas = finishBuild(buildWeatherObjectTops([component], 1, { isTransparent: () => false }));
    const crown = atlas.cells.indexOf(2 * atlas.width + 2);
    const knee = atlas.cells.indexOf(3 * atlas.width + 6);
    assert.ok(crown >= 0 && atlas.samples[crown * 4 + 3] > 0.9);
    assert.equal(atlas.samples[crown * 4], -100 / 128);
    assert.equal(knee, -1);
});
