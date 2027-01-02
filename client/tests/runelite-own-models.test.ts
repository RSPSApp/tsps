import "./browser-self";
import "./register-render-assets";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { JagexColor } from "@runelite/api/JagexColor";
import type { ModelData } from "@runelite/api/ModelData";
import { LocalPoint } from "@runelite/api/coords/LocalPoint";
import { GraphicsObjectCreated } from "@runelite/api/events";
import type { GameObject } from "@runelite/api/TileObject";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { ClientState } from "../game/ClientState";
import { GameState as EngineGameState } from "../game/login/GameState";
import { MapManager } from "../game/MapManager";
import { interpolateActorHeight } from "../game/scene/BridgeHeightSampler";
import { TILE_SURFACE_NONE, TILE_SURFACE_PLAIN } from "../game/scene/TileSurface";
import { WorldViewManager } from "../game/worldview/WorldViewManager";
import { GfxCache } from "../render/gfx/GfxCache";
import { GfxManager } from "../render/gfx/GfxManager";
import { isClientSpotAnim, registerClientSpotAnim, withClientSpotAnims } from "../render/gfx/clientGraphics";
import { WebGLMapSquare } from "../render/WebGLMapSquare";
import { Model as EngineModel } from "../rs/model/Model";
import { ModelData as EngineModelData } from "../rs/model/ModelData";
import { ClientImpl } from "../runelite/impl/ClientImpl";
import { bindEffectEvents } from "../runelite/impl/EffectEventSource";
import { SceneEventSource } from "../runelite/impl/SceneEventSource";

// Models a plugin makes and puts in the scene, and the colours it gives an object that is there.

/** A beam of light over a pile of loot: one colour, and half see-through. */
const BEAM = 5809, BEAM_COLOR = 6371;
const DOOR = 29879, NORMAL = 10;
const beamModel = Object.assign(new EngineModelData(), {
    verticesCount: 5, usedVertexCount: 5, faceCount: 4, priority: 0, textureFaceCount: 0,
    verticesX: Int32Array.of(-20, 20, 20, -20, 0), verticesY: Int32Array.of(0, 0, -10, -10, -300), verticesZ: Int32Array.of(-20, -20, 20, 20, 0),
    indices1: Int32Array.of(0, 1, 2, 3), indices2: Int32Array.of(1, 2, 3, 0), indices3: Int32Array.of(4, 4, 4, 4),
    faceAlphas: new Int8Array(4).fill(100), faceColors: new Uint16Array(4).fill(BEAM_COLOR),
});
const modelLoader = { getModel: (id: number) => id === BEAM ? beamModel : undefined };
const textureLoader: any = { isSd: () => false };
const spotAnimTypeLoader = withClientSpotAnims<any>({ load: () => undefined, getCount: () => 0, clearCache() {} });

let client: any, api: ClientImpl, bus: EventBus, source: SceneEventSource, maps: MapManager<any>, gfx: GfxManager;
/** What the renderer was asked to build again. */
let built: string[];

beforeEach(() => {
    Object.assign(ClientState, { baseX: 3200, baseY: 3200, plane: 0, scenePositionReady: true, inInstance: false, instanceTemplateChunks: null });
    GfxManager.tileGraphicListeners.clear();
    maps = new MapManager<any>(4, () => {});
    built = [];
    const renderer: any = { mapManager: maps, reloadLoc: ({ x, y }: { x: number; y: number }, id: number) => built.push(`${id} ${x},${y}`) };
    client = {
        gameState: EngineGameState.LOGGED_IN, renderer, modelLoader, textureLoader, spotAnimTypeLoader,
        worldViewManager: new WorldViewManager(), locTypeLoader: { load: () => ({ sizeX: 1, sizeY: 1, isInteractive: 1 }) },
    };
    renderer.osrsClient = client;
    renderer.gfxManager = gfx = new GfxManager(renderer);
    bus = new EventBus();
    api = new ClientImpl(client);
    source = new SceneEventSource(client, bus);
    bindEffectEvents(client, bus);
    source.tick();
});

const beam = (): ModelData => api.loadModelData(BEAM)!;
const tiles = () => [...gfx.activeInstances()].map(({ world, loop }) => [world!.tileX, world!.tileY, world!.level, loop]);

test("a model is changed and lit without touching the game's own", () => {
    const own = modelLoader.getModel(BEAM)!, shared = { getModel: () => own };
    client.modelLoader = shared;
    const before = [own.verticesX, own.verticesY, own.verticesZ, own.faceColors].map((array) => [...array]);
    const color = JagexColor.rgbToHSL(0xffff0000, 1);
    assert.equal(color, JagexColor.rgbToHSL(0xff0000, 1), "a Color's own number has its alpha too");

    const data = beam(), changed = data.cloneVertices().translate(5, -100, 7).scale(128, 200, 64).cloneColors();
    assert.equal(changed.getFaceColors()[0], BEAM_COLOR);
    changed.recolor(1, 2).recolor(BEAM_COLOR, 0xff00).recolor(0xff00 - 0x10000, color - 0x10000);
    assert.deepEqual([...new Set(changed.getFaceColors())], [color], "a short can be negative in Java");
    const model = changed.light(), same = EngineModelData.copyFrom(own, true, false, false, true);
    same.translate(5, -100, 7);
    same.resize(128, 200, 64);
    same.recolor(BEAM_COLOR, color);
    const lit = same.light(textureLoader, 64, 768, -50, -10, -50);
    assert.deepEqual([model.getVerticesX(), model.getVerticesY(), model.getVerticesZ()], [lit.verticesX, lit.verticesY, lit.verticesZ]);
    assert.deepEqual([model.getFaceColors1(), model.getFaceColors2(), model.getFaceColors3()], [lit.faceColors1, lit.faceColors2, lit.faceColors3]);
    assert.equal(model.getVerticesY()[0], Math.trunc((before[1][0] - 100) * 200 / 128));
    const first = [...model.getVerticesY()];
    changed.cloneVertices().translate(0, -50, 0).light();
    assert.deepEqual([...model.getVerticesY()], first, "a model that is lit already stays");
    assert.notDeepEqual(beam().light(0, 768).getFaceColors1(), beam().light().getFaceColors1());

    assert.deepEqual([own.verticesX, own.verticesY, own.verticesZ, own.faceColors].map((array) => [...array]), before);
    client.modelLoader = { getModel: () => undefined };
    assert.equal(api.loadModelData(BEAM), null);
});

test("an object of a plugin stands where it was put until it is taken away", () => {
    const told: unknown[] = [];
    bus.subscribe(GraphicsObjectCreated, (event) => told.push(event));
    const object = api.createRuneLiteObject();
    object.setActive(true);
    assert.deepEqual([object.isActive(), tiles()], [false, []], "it has nothing to show yet");
    object.setModel(beam().light());
    object.setActive(true);
    assert.equal(object.isActive(), false, "nor a place");
    object.setLocation(LocalPoint.fromScene(10, 12), 1);
    assert.equal(object.isActive(), false, "not before it is asked to");
    object.setActive(true);
    object.setActive(true);
    assert.deepEqual([object.isActive(), tiles()], [true, [[3210, 3212, 1, true]]]);
    object.setLocation(LocalPoint.fromScene(11, 12), 0);
    assert.deepEqual(tiles(), [[3211, 3212, 0, true]], "it moves, and there is still one");
    const drawn = () => new GfxCache(client.renderer).ensureFrameGeometry([...gfx.activeInstances()][0].spotId, 0, true)!.vertices;
    const large = drawn();
    object.setModel(beam().scale(64, 64, 64).light());
    assert.deepEqual(tiles(), [[3211, 3212, 0, true]]);
    assert.notDeepEqual(drawn(), large, "it changes");
    assert.deepEqual([told, [...api.getGraphicsObjects()]], [[], []], "it isn't a graphic of the game's");

    const other = api.createRuneLiteObject();
    other.setModel(beam().light());
    other.setLocation(LocalPoint.fromScene(11, 12), 0);
    other.setActive(true);
    object.setActive(false);
    object.setActive(false);
    assert.deepEqual([object.isActive(), other.isActive(), tiles().length], [false, true, 1]);
    object.setLocation(new LocalPoint(64, 64, 7), 0);
    object.setActive(true);
    assert.equal(object.isActive(), false, "on a boat that isn't there");
    // One of the client's own, which it registers only once.
    const own = registerClientSpotAnim({ modelId: BEAM, sequenceId: -1 });
    gfx.spawnAtTile(own, { x: 3211, y: 3212, level: 0 });
    gfx.clear();
    assert.equal(isClientSpotAnim(own), true);
    assert.equal(other.isActive(), false, "the client cleared it at logout");
    other.setActive(true);
    assert.equal(other.isActive(), true);
    client.renderer.gfxManager = new GfxManager(client.renderer);
    assert.equal(other.isActive(), false, "another renderer doesn't have it");
});

test("the renderer draws its model as it is, also off the middle of a tile", () => {
    const cache = new GfxCache(client.renderer);
    const shown = (x: number, y: number) => {
        const object = api.createRuneLiteObject();
        object.setModel(beam().light());
        object.setLocation(new LocalPoint(x, y), 0);
        object.setActive(true);
        const { spotId } = [...gfx.activeInstances()].at(-1)!, geometry = cache.ensureFrameGeometry(spotId, 0, false) ?? assert.fail();
        const transparent = cache.ensureFrameGeometry(spotId, 0, true) ?? assert.fail();
        const view = [geometry, transparent].find(({ indices }) => indices.length > 0) ?? assert.fail("faces");
        client.renderer.gfxRenderer = { getCache: () => cache };
        if (x % 128 === 64) gfx.clear();
        else object.setActive(false);
        client.renderer.gfxRenderer = undefined;
        assert.equal(isClientSpotAnim(spotId), false, "forgotten with it");
        assert.equal(cache.ensureFrameGeometry(spotId, 0, true)?.indices.length ?? 0, 0, "its geometry too");
        const bytes = new DataView(view.vertices.buffer, view.vertices.byteOffset), stride = view.vertices.byteLength / (Math.max(...view.indices) + 1);
        return [...view.indices].map((i) => [(bytes.getUint32(i * stride, true) >>> 17) - 16384, (bytes.getUint32(i * stride + 8, true) >>> 17) - 16384]);
    };
    const middle = shown(10 * 128 + 64, 12 * 128 + 64), aside = shown(10 * 128 + 74, 12 * 128 + 44);
    assert.deepEqual(aside, middle.map(([x, z]) => [x + 10, z - 20]));
});

test("its model stands on the ground at its own place, also on an uneven tile", () => {
    // Each tile has one high corner, in the south-east, and is drawn as two triangles; twice as high a level up.
    const ground = (surface: number) => (x: number, y: number, level: number) =>
        -interpolateActorHeight(392, 536, 392, 392, x - Math.floor(x), y - Math.floor(y), surface) / 128 * (level + 1);
    client.sceneGeometry = { tileHeight: ground(TILE_SURFACE_NONE), actorTileHeight: ground(TILE_SURFACE_PLAIN) };
    const model = beam().light(), cache = new GfxCache(client.renderer);
    const lifted = (x: number, y: number, level: number) => {
        const object = api.createRuneLiteObject();
        object.setModel(model);
        object.setLocation(new LocalPoint(x, y), level);
        object.setActive(true);
        const { spotId } = [...gfx.activeInstances()].at(-1)!;
        return cache.getModel(spotId, 0)!.verticesY[0] - model.getVerticesY()[0];
    };
    assert.deepEqual([lifted(1344, 1600, 0), lifted(1280, 1536, 0), lifted(1344, 1632, 0), lifted(1280, 1536, 1)], [0, 72, 36, 144]);
});

/** A square with the one object, as the renderer's index has it. */
function load(id: number, x: number, y: number) {
    const index = (now: number | undefined) => {
        const planes = [0, 1, 2, 3].map((plane) => {
            const offsets = new Uint32Array(64 * 64 + 1);
            if (plane === 0 && now !== undefined) offsets.fill(1, (y & 63) * 64 + (x & 63) + 1);
            return { offsets, ids: Int32Array.from(plane || now === undefined ? [] : [now]), typeRots: Uint8Array.from(plane || now === undefined ? [] : [NORMAL | 64]) };
        });
        return { tileLocOffsetsByLevel: planes.map((p) => p.offsets), tileLocIdsByLevel: planes.map((p) => p.ids), tileLocTypeRotByLevel: planes.map((p) => p.typeRots) };
    };
    const map = Object.assign(Object.create(WebGLMapSquare.prototype), {
        mapX: x >> 6, mapY: y >> 6, renderPosX: x >> 6, renderPosY: y >> 6, borderSize: 6, heightMapSize: 76, collisionMaps: [],
        locDataChangedListeners: new Set(), locIdsAtLocalBuffer: [], locTypeRotsAtLocalBuffer: [], ...index(id), delete() {},
    });
    maps.addMap(x >> 6, y >> 6, map);
    return (now: number | undefined) => map.refreshLocSceneMetadata({ collisionDatas: [], ...index(now) });
}

test("what a plugin writes in an object's face colours gets drawn, until the object goes", () => {
    const change = load(DOOR, 3210, 3212);
    const own = (...colors: number[][]) => Object.assign(new EngineModel(), {
        faceCount: colors[0].length, faceColors1: Int32Array.from(colors[0]), faceColors2: Int32Array.from(colors[1]), faceColors3: Int32Array.from(colors[2]),
    });
    let model = own([1, 2], [3, 4], [5, -2]), form = DOOR;
    client.locTypeLoader = { load: () => ({ id: DOOR, sizeX: 1, sizeY: 1, isInteractive: 1, transforms: [DOOR, DOOR + 1], transform: () => ({ id: form }) }) };
    client.sceneGeometry = { locModels: () => [model] };
    const door = (): GameObject => api.getScene().getTiles()[0][10][12].getGameObjects()[0]!;
    const colors = () => {
        const shown = door().getRenderable().getModel()!;
        return [shown.getFaceColors1(), shown.getFaceColors2(), shown.getFaceColors3()];
    };
    const painted = () => [...source.hides.paintedLocs!()!].map(([key, { colors: corners }]) => [key, corners.map((corner) => [...corner])]);
    const AGAIN = [`${DOOR} 3210,3212`];
    const next = () => {
        source.tick();
        return [built.splice(0), painted()];
    };
    const KEY = `3210,3212,0,${DOOR},${NORMAL | 64}`;
    source.tick();
    colors();
    assert.deepEqual(next(), [[], []], "only looked at");

    const before = colors().map((corner) => corner.slice());
    for (const corner of colors()) corner.fill(9);
    assert.deepEqual(colors().map((corner) => [...corner]), [[9, 9], [9, 9], [9, 9]], "what it wrote is there the next time");
    assert.deepEqual([[...model.faceColors1], built], [[1, 2], []], "the client's own stay");
    assert.deepEqual(next(), [[`${DOOR} 3210,3212`], [[KEY, [[9, 9], [9, 9], [9, 9]]]]]);
    const map = source.hides.paintedLocs!();
    assert.deepEqual(next()[0], [], "built once");
    assert.ok(source.hides.paintedLocs!() === map);
    colors()[1][0] = 8;
    assert.deepEqual([...map!.values()][0].colors[1][0], 9, "what the renderer has is replaced, not edited");
    assert.deepEqual(next(), [[`${DOOR} 3210,3212`], [[KEY, [[9, 9], [8, 9], [9, 9]]]]]);

    colors().forEach((corner, i) => corner.set(before[i]));
    assert.deepEqual(next(), [[`${DOOR} 3210,3212`], []], "put back");

    colors()[0].fill(7);
    next();
    model = own([1], [3], [5]);
    assert.deepEqual(colors().map((corner) => [...corner]), [[1], [3], [5]], "it shows another model now");
    assert.deepEqual(next(), [AGAIN, []], "so the old one's paint goes");
    colors()[0].fill(7);
    assert.equal((next()[1] as unknown[]).length, 1);

    form = DOOR + 1;
    model = own([11], [13], [15]);
    assert.deepEqual(colors().map((corner) => [...corner]), [[11], [13], [15]], "and another form, with as many faces");
    assert.deepEqual(next(), [AGAIN, []]);
    colors()[0].fill(7);
    next();
    assert.deepEqual([...source.hides.paintedLocs!()!.values()].map((paint) => [paint.form, [...paint.own[0]]]), [[DOOR + 1, [11]]]);
    form = DOOR;
    model = own([1], [3], [5]);
    colors()[0].fill(7);
    next();
    change(undefined);
    assert.deepEqual(next(), [AGAIN, []]);
    change(DOOR);
    assert.deepEqual([...colors()[0]], [1], "one that comes there later is another");
    colors()[0].fill(7);
    next();
    source.leave();
    assert.deepEqual(next(), [AGAIN, []], "a scene that is loaded again has its own colours back");
    assert.deepEqual([...colors()[0]], [1]);
});
