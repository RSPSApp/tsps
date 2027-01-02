import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, beforeEach, mock, test } from "node:test";
import type { Actor, NPC } from "@runelite/api/Client";
import { LocalPoint } from "@runelite/api/coords/LocalPoint";
import { AnimationChanged } from "@runelite/api/events";
import type { Model } from "@runelite/api/Model";
import { BEHIND_CAMERA, Perspective } from "@runelite/api/Perspective";
import { Point } from "@runelite/api/Point";
import type { WorldView } from "@runelite/api/WorldView";
import { RecordingGraphics2D } from "@runelite/awt/Graphics2D";
import { convexPieces, type Outline, Polygon, Rectangle, Shapes } from "@runelite/awt/Shapes";
import { Hooks } from "@runelite/client/callback/Hooks";
import { RenderCallbackManager } from "@runelite/client/callback/RenderCallbackManager";
import { EventBus } from "@runelite/client/eventbus/EventBus";
import { GLGraphics2D } from "@runelite/client/ui/overlay/GLGraphics2D";
import { ClientState } from "../game/ClientState";
import { createNpcEcs } from "../game/ecs/createNpcEcs";
import { PlayerEcs } from "../game/ecs/PlayerEcs";
import { MapManager } from "../game/MapManager";
import { PlayerAnimController } from "../game/PlayerAnimController";
import { sceneTileHeight } from "../game/scene/SceneGeometry";
import { TILE_SURFACE_PLAIN, withSurfaceLayers } from "../game/scene/TileSurface";
import { WorldViewManager } from "../game/worldview/WorldViewManager";
import { GfxManager } from "../render/gfx/GfxManager";
import { Model as EngineModel } from "../rs/model/Model";
import { ActorEventSource } from "../runelite/impl/ActorEventSource";
import { ClientImpl } from "../runelite/impl/ClientImpl";
import { convexHull } from "../runelite/impl/convexHull";
import { type Box, rectangleUnion } from "../runelite/impl/rectangleUnion";
import { TileObjectImpl } from "../runelite/impl/TileObjectImpl";

// The models plugins read, where they are on the canvas, and the shapes made of them, from the
// renderers' own posing and placing code.

const GOBLIN = 655, TROLL = 900, WALKING = 5, WAVING = 7, BENCH = 1088, FENCE = 980, WALL_CORNER = 2, NORMAL = 10, DIAGONAL = 11;
let WebGLMapSquare: any, render: any, modelGeometry: any, PlayerPoseGeometry: any;
let client: any, api: ClientImpl, host: any, maps: MapManager<any>, gfx: GfxManager, main: WorldView;

before(async () => {
    (globalThis as any).self = globalThis;
    for (const extension of [".glsl", ".wgsl", ".vert", ".frag"]) {
        require.extensions[extension] = (module: any, file: string) => { module.exports = readFileSync(file, "utf8"); };
    }
    ({ WebGLMapSquare } = await import("../render/WebGLMapSquare"));
    render = await import("../render/render");
    ({ modelGeometry } = await import("../render/render/interact/modelGeometry"));
    ({ PlayerPoseGeometry } = await import("../render/webgpu/actors/actorPlayers"));
});

/** A lopsided pyramid, so that no turn or mirror image of it looks the same, with a hidden and a see-through face. */
function pyramid(size = 1): EngineModel {
    return Object.assign(new EngineModel(), {
        verticesCount: 4, faceCount: 6,
        verticesX: Int32Array.from([-20, 90, 10, 15], (v) => v * size), verticesY: Int32Array.from([0, 0, 0, -180], (v) => v * size),
        verticesZ: Int32Array.from([-30, -10, 70, 5], (v) => v * size),
        indices1: Int32Array.from([0, 1, 2, 0, 0, 0]), indices2: Int32Array.from([1, 2, 0, 2, 1, 1]), indices3: Int32Array.from([3, 3, 3, 1, 2, 3]),
        faceColors1: new Int32Array(6).fill(10), faceColors2: new Int32Array(6).fill(20), faceColors3: Int32Array.from([30, 30, 30, -1, -2, 30]),
        faceAlphas: Int8Array.from([0, 0, 0, 0, 0, -1]),
    });
}

/** A map square whose ground rises to the east on plane 0 and lies lower on plane 1. */
function load(mapX: number, mapY: number, flags: (level: number, x: number, y: number) => number = () => 0) {
    const size = 76, heightMapData = new Int16Array(4 * size * size);
    for (let plane = 0; plane < 4; plane++) {
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) heightMapData[(plane * size + y) * size + x] = plane * 30 + (plane ? 0 : mapX * 64 + x - 6 - 3190);
        }
    }
    const map = Object.assign(Object.create(WebGLMapSquare.prototype), {
        mapX, mapY, renderPosX: mapX, renderPosY: mapY, borderSize: 6, heightMapSize: size, heightMapData, collisionMaps: [], interactionPlane: -1,
        locDataChangedListeners: new Set(), locsAnimated: [], getTileRenderFlag: flags, delete() {},
    });
    maps.addMap(mapX, mapY, map);
}

beforeEach(() => {
    Object.assign(ClientState, { baseX: 3200, baseY: 3200, plane: 0, scenePositionReady: true, inInstance: false, instanceTemplateChunks: null });
    maps = new MapManager<any>(4, () => {});
    gfx = new GfxManager({} as any);
    const playerEcs = new PlayerEcs();
    const seqTypeLoader: any = { load: (id: number) => ({ verticalOffset: id === WALKING ? 8 : id === WAVING ? 24 : 0 }) };
    const sizes: Record<number, object> = { [TROLL]: { size: 2, footprintSize: 102 } };
    client = {
        npcEcs: createNpcEcs(() => undefined, () => {}), playerEcs, worldViewManager: new WorldViewManager(), seqTypeLoader,
        playerAnimController: new PlayerAnimController(playerEcs, seqTypeLoader, {} as any), controlledPlayerServerId: 1, varManager: {},
        npcTypeLoader: { load: (id: number) => ({ id, name: "Goblin", size: 1, footprintSize: 51, ...sizes[id] }) },
        locTypeLoader: { load: (id: number) => ({ id, sizeX: 1, sizeY: id === BENCH ? 2 : 1, seqId: -1 }) },
        camera: { viewportXOffset: 0, viewportYOffset: 0, viewportWidth: 800, viewportHeight: 600, viewportZoom: 512, getViewZoomScale: () => 1.25 },
        renderer: { mapManager: maps },
    };
    host = {
        osrsClient: client, mapManager: maps, getControlledPlayerWorldViewId: () => -1, getWorldEntityDeckHeight: () => 0,
        getInteractNpcModelLoader: () => ({ getModel: (type: any) => pyramid(type.size) }), shouldLayerNpcMovementSequence: () => false,
        resolveNpcMovementSequenceIds: () => ({ movementSeqId: WALKING, idleSeqId: WALKING }),
        // Straight pieces differ by their turn, as the loader makes them.
        getInteractLocModelLoader: () => ({ getModelAnimated: (_type: any, modelType: number, rotation: number) => pyramid(1 + rotation + modelType / 10), seqTypeLoader, seqFrameLoader: {} }),
        hasNoVisibleFaces: () => false,
    };
    for (const name of ["getPreferredMapForWorldTile", "getMapLocalTile", "getHeightSamplePlaneForTile", "getTileHeightAtPlane", "sampleHeightAtExactPlane", "buildModelTrianglePoints", "buildPlayerModelHighlightTriangles"]) {
        host[name] = (...args: unknown[]) => render[name](host, ...args);
    }
    client.sceneGeometry = {
        ...modelGeometry(host, () => gfx),
        tileHeight: (...at: [number, number, number]) => sceneTileHeight(host, ...at),
        // 40 pixels a tile, seen from the south: north lies deeper, and the camera stands at 3195.
        worldToScreen: (x: number, height: number, y: number) => {
            const depth = (y - 3180) / 20;
            return y < 3195 ? undefined : [(x - 3200) * 40 / depth, 400 + (height * 40 - (y - 3200) * 10) / depth];
        },
        npcHeight: () => 150, locsAtTile: () => [],
        npcModelPoints: (ecsId: number, serverId: number) => render.buildNpcModelHighlightTriangles(host, { kind: "npc", ecsId, serverId, npcTypeId: 0, plane: 0 }),
        actorGraphics: (type: "npc" | "player", id: number) => gfx.getActorInstances(type, id),
        locModelPoints: (loc: any) => render.buildLocModelHighlightParts(host, {
            kind: "loc", locId: loc.id, tileX: loc.tileX, tileY: loc.tileY, plane: loc.plane, locModelType: loc.shape, locRotation: loc.rotation }),
    };
    api = new ClientImpl(client);
    main = api.getTopLevelWorldView();
    load(50, 50);
    load(51, 50);
});

let index = 0;
function npc({ type = GOBLIN, x = 3210 * 128 + 50, y = 3212 * 128 + 90, rotation = 300, view = -1 } = {}): NPC {
    const { npcEcs } = client, size = type === TROLL ? 2 : 1;
    const slot = npcEcs.createNpc(x >> 13, y >> 13, type, size, x & 8191, y & 8191, 0, rotation, (x >> 7) & 63, (y >> 7) & 63);
    if (view >= 0) npcEcs.setWorldViewId(slot, view);
    npcEcs.setServerMapping(slot, ++index);
    return api.getNpcs().find((one) => (one as any).slot === slot)!;
}

/** As the plugins do it: where an actor's corners are on the canvas. */
function corners(actor: Actor): Array<[number, number]> {
    const model = actor.getModel()!, at = actor.getLocalLocation(), x2d: number[] = [], y2d: number[] = [];
    const height = Perspective.getFootprintTileHeight(client, at, 0, actor.getFootprintSize()) - actor.getAnimationHeightOffset();
    Perspective.modelToCanvas(client, model.getVerticesCount(), at.x, at.y, height, actor.getCurrentOrientation(),
        model.getVerticesX(), model.getVerticesZ(), model.getVerticesY(), x2d, y2d);
    return x2d.map((x, i) => [x, y2d[i]]);
}
const unique = (points: Iterable<readonly number[]>) => [...new Set([...points].map(([x, y]) => `${x},${y}`))].sort();
/** Where the renderer's own outline has them. */
const onCanvas = (points: ReadonlyArray<readonly [number, number, number]>) =>
    unique(points.map((point) => client.sceneGeometry.worldToScreen(...point).map(Math.round)));

const near = (a: string[], b: string[]): void => {
    assert.equal(a.length, b.length, `${a} | ${b}`);
    for (const point of a) {
        const [x, y] = point.split(",").map(Number);
        assert.ok(b.some((other) => { const [ox, oy] = other.split(",").map(Number); return Math.abs(ox - x) <= 1 && Math.abs(oy - y) <= 1; }), `${point} in ${b}`);
    }
};

test("an NPC's model lands on the canvas where the renderer draws it, turned, on a slope and lifted by its animation", () => {
    for (const rotation of [0, 300, 1400]) {
        const actor = npc({ rotation });
        near(unique(corners(actor)), onCanvas(client.sceneGeometry.npcModelPoints((actor as any).slot, index)));
    }
    const troll = npc({ type: TROLL, x: 3215 * 128, y: 3215 * 128 });
    near(unique(corners(troll)), onCanvas(client.sceneGeometry.npcModelPoints((troll as any).slot, index)));
    assert.deepEqual([troll.getFootprintSize(), troll.getComposition()!.getFootprintSize(), troll.getAnimationHeightOffset()], [102, 102, 8]);
    client.npcEcs.setSequenceId((troll as any).slot, WAVING);
    assert.equal(troll.getAnimationHeightOffset(), 24, "a wave over a stand lifts it as the wave does");
});

test("a player's model and hull", () => {
    const shown = mock.method(PlayerPoseGeometry.prototype, "model", () => pyramid());
    const { playerEcs } = client, slot = playerEcs.allocatePlayer(1);
    playerEcs.teleport(slot, 3211, 3213, 0);
    playerEcs.rotation[slot] = 700;
    const me = api.getLocalPlayer()!;
    const points = client.sceneGeometry.playerModelPoints(slot);
    near(unique(corners(me)), onCanvas(points));
    assert.equal(me.getModel()!.useBoundingBox(), true);
    assert.equal(me.getFootprintSize(), 51);
    assert.deepEqual(me.getConvexHull(), convexHull(points.map((point: [number, number, number]) => client.sceneGeometry.worldToScreen(...point))));
    playerEcs.setIsHidden(slot, true);
    assert.deepEqual([me.getModel(), me.getConvexHull()], [null, null]);
    shown.mock.restore();
});

test("what a plugin writes to an actor's colours doesn't reach the client's model", () => {
    const model = pyramid(), shown = mock.method(PlayerPoseGeometry.prototype, "model", () => model);
    // The loader keeps the models of NPCs.
    host.getInteractNpcModelLoader = () => ({ getModel: () => model });
    client.playerEcs.teleport(client.playerEcs.allocatePlayer(1), 3211, 3213, 0);
    const goblin = npc();
    for (const actor of [api.getLocalPlayer()!, goblin]) {
        const written = actor.getModel()!;
        written.getFaceColors1()[0] = 999;
        assert.equal(written.getFaceColors1()[0], 999, "its own copy, each time the same");
        assert.equal(actor.getModel()!.getFaceColors1()[0], 10);
    }
    shown.mock.restore();
});

test("the arrays of a model, and none once the NPC has left", () => {
    const goblin = npc(), model = goblin.getModel()!;
    assert.deepEqual([model.getVerticesCount(), model.getFaceCount()], [4, 6]);
    assert.deepEqual([...Array(3)].map((_, i) => [model.getFaceIndices1()[i], model.getFaceIndices2()[i], model.getFaceIndices3()[i]]), [[0, 1, 3], [1, 2, 3], [2, 0, 3]]);
    assert.deepEqual([model.getFaceColors1()[0], model.getFaceColors2()[0], model.getFaceColors3()[4], model.getFaceTransparencies()![5]], [10, 20, -2, -1]);
    assert.equal(model.getModel(), model);
    assert.equal(model.useBoundingBox(), true);
    assert.equal(npc({ type: TROLL }).getModel()!.useBoundingBox(), false, "only NPCs of one tile");
    client.worldViewManager.flattenedNpcs = new Set([(goblin as any).slot]);
    assert.ok(Math.abs(goblin.getModel()!.getVerticesY()[3] - -6.8) < 0.01, "flat under a boat, as it is drawn");
    client.npcEcs.destroyNpc((goblin as any).slot);
    const next = npc();
    assert.equal((next as any).slot, (goblin as any).slot);
    assert.deepEqual([goblin.getModel(), goblin.getConvexHull()], [null, null], "not the next one's in its place");
    assert.ok(next.getModel());
});

test("a model's box", () => {
    const box = (model: Model, turn: number) => {
        const { getCenterX, getCenterY, getCenterZ, getExtremeX, getExtremeY, getExtremeZ } = model.getAABB(turn);
        return [getCenterX(), getCenterY(), getCenterZ(), getExtremeX(), getExtremeY(), getExtremeZ()];
    };
    const troll = npc({ type: TROLL }).getModel()!, goblin = npc().getModel()!;
    assert.deepEqual(box(troll, 0), [70, -180, 40, 110, 180, 100]);
    assert.deepEqual(box(troll, 512), [40, -180, -70, 100, 180, 110], "turned west, its east side is south");
    assert.deepEqual(box(goblin, 0), [35, -90, 20, 63, 90, 58], "what is only tested by its box has 8 more around it");
    const thin = Object.assign(pyramid(), { verticesX: new Int32Array(4) });
    host.getInteractNpcModelLoader = () => ({ getModel: () => thin });
    assert.equal(npc({ type: TROLL }).getModel()!.getAABB(0).getExtremeX(), 32, "never thinner than half a tile");
});

test("a point behind the camera or on a boat has no place on the canvas", () => {
    const at = (view: WorldView | null, y: number) => {
        const x2d = new Int32Array(1), y2d = new Int32Array(1);
        const place = [1, 1280, y, 0, 0, [0], [0], [0], x2d, y2d] as const;
        if (view) Perspective.modelToCanvas(client, view, ...place);
        else Perspective.modelToCanvas(client, ...place);
        return [x2d[0], y2d[0]];
    };
    assert.deepEqual(at(null, 0), [400, 400]);
    assert.deepEqual(at(main, 0), [400, 400]);
    assert.deepEqual(at(main, -128 * 6), [BEHIND_CAMERA, BEHIND_CAMERA]);
    assert.deepEqual(at({ isTopLevel: () => false } as WorldView, 0), [BEHIND_CAMERA, BEHIND_CAMERA]);
    assert.deepEqual(Perspective.localToCanvas(client, 1280, 0, -128), new Point(400, 360), "a tile up");
    assert.equal(Perspective.localToCanvas(client, 1280, -128 * 6, 0), null);
});

test("the click area of a model is around its faces, in its box", () => {
    const troll = npc({ type: TROLL, x: 3215 * 128, y: 3205 * 128, rotation: 0 }), at = troll.getLocalLocation();
    const area = (model: Model | null) => Perspective.getClickbox(client, main, model, 0, at.x, at.y, 0);
    assert.equal(area(null), null);
    const shape = area(troll.getModel()) as Shapes<Polygon>;
    assert.ok(shape instanceof Shapes);
    const x2d: number[] = [], y2d: number[] = [], model = troll.getModel()!;
    Perspective.modelToCanvas(client, 4, at.x, at.y, 0, 0, model.getVerticesX(), model.getVerticesZ(), model.getVerticesY(), x2d, y2d);
    const bounds = shape.getBounds(), low = Math.max(...y2d), left = Math.min(...x2d);
    for (let i = 0; i < 4; i++) assert.ok(x2d[i] >= bounds.x && x2d[i] <= bounds.x + bounds.width && y2d[i] >= bounds.y && y2d[i] <= bounds.y + bounds.height);
    assert.ok(bounds.y + bounds.height <= low + 5 && bounds.x >= left - 5, "five pixels around a face at the most");
    assert.ok(bounds.x < left, "but some, where the box leaves room");
    const box = area({ ...wrap(model), useBoundingBox: () => true }) as Polygon;
    assert.ok(box instanceof Polygon);
    for (const { points } of shape.getShapes()) {
        for (const [x, y] of points) assert.ok(box.contains(x, y) || edgeDistance(box.points, x, y) < 0.01, `${x},${y} in the box`);
    }
    // The camera stands in it: the corner behind it takes its faces along.
    Perspective.modelToCanvas(client, 4, at.x, -610, 0, 0, model.getVerticesX(), model.getVerticesZ(), model.getVerticesY(), x2d, y2d);
    assert.deepEqual(x2d.map((x) => x === BEHIND_CAMERA), [true, false, false, false]);
    const close = Perspective.getClickbox(client, main, model, 0, at.x, -610, 0)!.getBounds();
    assert.ok(close.x >= Math.min(...x2d.slice(1)) - 5 && close.y + close.height <= Math.max(...y2d.slice(1)) + 5, JSON.stringify(close));
    // Only hidden faces, or a view that lies elsewhere.
    assert.equal(area({ ...wrap(model), getFaceColors3: () => new Int32Array(6).fill(-2) }), null);
    client.camera.viewportXOffset = 5000;
    assert.equal(area(model), null);
});

const wrap = (model: Model): Model => Object.fromEntries(Object.getOwnPropertyNames(Object.getPrototypeOf(model))
    .filter((name) => name !== "constructor").map((name) => [name, (...args: unknown[]) => (model as any)[name](...args)])) as any;
function edgeDistance(points: Outline, x: number, y: number): number {
    return Math.min(...points.map(([ax, ay], i) => {
        const [bx, by] = points[(i + 1) % points.length], length = (bx - ax) ** 2 + (by - ay) ** 2;
        const part = length ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / length)) : 0;
        return Math.hypot(ax + (bx - ax) * part - x, ay + (by - ay) * part - y);
    }));
}

/** The same numbers every run. */
function random(seed: number): (below: number) => number {
    return (below) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % below; };
}
const inside = (outlines: readonly Outline[], x: number, y: number) => outlines.filter((points) => new Polygon(points).contains(x, y)).length % 2 === 1;

test("rectangles together cover exactly what each of them covers", () => {
    const next = random(7);
    for (let round = 0; round < 60; round++) {
        const boxes = Array.from({ length: 1 + next(12) }, (): Box => { const x = next(20), y = next(20); return [x, y, x + next(9), y + next(9)]; });
        const outlines = rectangleUnion(boxes).map(({ points }) => points);
        for (let x = 0.5; x < 30; x++) {
            for (let y = 0.5; y < 30; y++) {
                assert.equal(inside(outlines, x, y), boxes.some(([x1, y1, x2, y2]) => x > x1 && x < x2 && y > y1 && y < y2), `${JSON.stringify(boxes)} at ${x},${y}`);
            }
        }
    }
    assert.equal(rectangleUnion([[0, 0, 9, 3], [0, 6, 9, 9], [0, 0, 3, 9], [6, 0, 9, 9]]).length, 2, "a ring has an outer and an inner outline");
    assert.equal(rectangleUnion([[0, 0, 5, 5], [5, 0, 9, 5]]).length, 1, "side by side they are one");
});

test("any shape is filled by pieces that don't overlap", () => {
    const next = random(3);
    const star: Outline = [0, 2, 4, 1, 3].map((i) => [20 + 18 * Math.sin(i * 1.2566), 20 - 18 * Math.cos(i * 1.2566)]);
    const arrow: Outline = [[0, 0], [30, 15], [0, 30], [12, 15]];
    const ring: Outline[] = [[[0, 0], [30, 0], [30, 30], [0, 30]], [[10, 8], [20, 8], [20, 22], [10, 22]]];
    const dented = Array.from({ length: 5 }, (): Outline[] => [Array.from({ length: 9 }, (_, i) => {
        const far = 6 + next(14), angle = i * Math.PI * 2 / 9;
        return [20 + far * Math.cos(angle), 20 + far * Math.sin(angle)];
    })]);
    const bow: Outline = [[2, 3], [35, 30], [35, 6], [4, 28]];
    for (const outlines of [[arrow], ring, [star], [bow], [star, bow], ...dented]) {
        const pieces = convexPieces(outlines);
        for (let x = 0.37; x < 40; x += 1.3) {
            for (let y = 0.41; y < 40; y += 1.3) {
                assert.equal(pieces.filter((piece) => new Polygon(piece).contains(x, y)).length, Number(inside(outlines, x, y)), `${x},${y}`);
            }
        }
    }
    assert.ok(convexPieces([star]).length > 1, "a star turns one way, but isn't convex");
    const tile: Outline = [[0, 0], [10, 2], [12, 9], [1, 8]];
    assert.deepEqual(convexPieces([tile]), [tile], "a tile is drawn as before");
});

test("a shape of several parts is drawn, filled, recorded and told apart", () => {
    const calls: Array<[string, number]> = [];
    const gl = new GLGraphics2D({ renderer: {
        drawPolyline: (points: unknown[]) => calls.push(["line", points.length]), drawPolygon: (points: unknown[]) => calls.push(["fill", points.length]),
    }, fontLoader: () => undefined } as any);
    const ring = new Shapes([new Polygon([[0, 0], [30, 0], [30, 30], [0, 30]]), new Polygon([[10, 10], [20, 10], [20, 20], [10, 20]])]);
    const recorded = new RecordingGraphics2D({ stringWidth: () => 0, getHeight: () => 0 });
    recorded.draw(ring);
    recorded.fill(ring);
    recorded.replay(gl);
    assert.deepEqual(calls, [["line", 4], ["line", 4], ["fill", 4], ["fill", 4], ["fill", 4], ["fill", 4]], "both outlines, and a fill around the hole");
    assert.deepEqual(gl.drawn.at(-1), { x: 0, y: 0, w: 30, h: 30 });
    const other = new RecordingGraphics2D({ stringWidth: () => 0, getHeight: () => 0 });
    other.draw(new Shapes([ring.getShapes()[0], new Rectangle(10, 10, 9, 10)]));
    other.fill(ring);
    assert.notEqual(other.signature(), recorded.signature());
    assert.deepEqual(ring.getBounds(), new Rectangle(0, 0, 30, 30));
    assert.deepEqual([ring.contains(15, 15), ring.contains(40, 15)], [true, false]);
});

test("an object's model is the one the scene places around its middle", () => {
    const object = (shape: number, rotation: number) => new TileObjectImpl(client, main, { id: shape === WALL_CORNER ? FENCE : BENCH, tileX: 3210, tileY: 3212, plane: 0, shape, rotation }, () => undefined);
    for (const [shape, rotation] of [[NORMAL, 0], [NORMAL, 3], [WALL_CORNER, 1]]) {
        const placed = object(shape, rotation), model = placed.getRenderable().getModel()!, x2d: number[] = [], y2d: number[] = [];
        Perspective.modelToCanvas(client, 4, placed.getX(), placed.getY(), placed.getZ(), placed.getModelOrientation(), model.getVerticesX(), model.getVerticesZ(), model.getVerticesY(), x2d, y2d);
        near(unique(x2d.map((x, i) => [x, y2d[i]])), onCanvas(client.sceneGeometry.locModelPoints(placed.loc)[0]));
        assert.equal(model.useBoundingBox(), false);
    }
    assert.deepEqual([...object(DIAGONAL, 2).getRenderable().getModel()!.getVerticesX()], [...object(NORMAL, 2).getRenderable().getModel()!.getVerticesX()],
        "a diagonal one is the straight one, which getModelOrientation() turns");
    host.getInteractLocModelLoader = () => undefined;
    assert.equal(object(NORMAL, 0).getRenderable().getModel(), null);
});

test("a plugin plays an animation and takes graphics off without hearing of it", () => {
    const { playerEcs, npcEcs } = client, slot = playerEcs.allocatePlayer(1), me = api.getLocalPlayer()!, goblin = npc();
    const bus = new EventBus(), heard: string[] = [];
    new ActorEventSource(client, bus);
    bus.subscribe(AnimationChanged, (event) => heard.push(String(event.getActor().getAnimation())));
    for (const actor of [me, goblin]) {
        actor.setAnimation(WAVING);
        actor.setAnimationFrame(3);
        assert.deepEqual([actor.getAnimation(), actor.getAnimationFrame()], [WAVING, 3]);
        actor.setAnimation(WALKING);
        assert.deepEqual([actor.getAnimation(), actor.getAnimationFrame()], [WALKING, 3], "the frame stays");
        actor.setAnimation(-1);
        assert.equal(actor.getAnimation(), -1);
    }
    assert.deepEqual(heard, []);
    playerEcs.setAnimActionSeqId(slot, WAVING);
    npcEcs.setSequenceId((goblin as any).slot, WAVING);
    assert.deepEqual(heard, ["7", "7"], "the server's own are heard");

    gfx.spawnAttachedToNpc(100, index, "ground");
    gfx.spawnAttachedToNpc(101, index, "ground", undefined, false, 0, 2);
    gfx.playVisual("npc", index, { id: 102, speed: 1, durationMs: 1000, loop: false, height: 0 }, "a plugin's");
    assert.deepEqual(goblin.getSpotAnims().map((graphic) => graphic.getId()), [100, 101]);
    goblin.clearSpotAnims();
    assert.deepEqual([goblin.getSpotAnims(), goblin.getGraphic()], [[], -1]);
    assert.deepEqual([...gfx.getActorInstances("npc", index)].map(({ spotId }) => spotId), [102], "what a plugin plays stays");
});

test("the flags and heights of the scene's tiles and the forty around it", () => {
    load(50, 50, (level, x, y) => level === 1 && x === 10 && y === 12 ? 2 : 0);
    const scene = api.getScene(), settings = scene.getExtendedTileSettings(), heights = scene.getTileHeights();
    assert.deepEqual([settings.length, settings[0].length, settings[0][0].length], [4, 184, 184]);
    assert.deepEqual([heights.length, heights[0].length, heights[0][0].length], [4, 185, 185]);
    assert.deepEqual([settings[1][50][52], settings[0][50][52], settings[1][51][52]], [2, 0, 0]);
    // The map's steps are 8 units, and the ground rises one a tile from 3190.
    assert.deepEqual([heights[0][50][52], heights[0][51][52], heights[1][50][52]], [-160, -168, -240]);
    assert.equal(heights[0][40 + 64][50], -74 * 8, "on into the next map square");
    for (const plane of [0, 1]) {
        const at = new LocalPoint(20 * 128, 20 * 128);
        assert.equal(heights[plane][60][60], Perspective.getTileHeight(client, at, plane), "as the ground is drawn");
    }
    assert.equal(scene.getTileHeights(), heights, "not read again");
    load(50, 50, () => 4);
    assert.equal(api.getScene().getExtendedTileSettings()[0][50][52], 4, "until a map square changes");
});

test("an actor stands on the highest ground under it, on the level its middle is on", () => {
    const height = (x: number, size: number) => Perspective.getFootprintTileHeight(client, new LocalPoint(x, 12 * 128 + 64), 0, size);
    assert.equal(height(10 * 128 + 64, 0), -164);
    assert.equal(height(10 * 128 + 64, 128), -168);
    assert.equal(height(10 * 128 + 64, 51), Perspective.getTileHeight(client, new LocalPoint(10 * 128 + 89, 12 * 128 + 64), 0));
    load(50, 50, (level, x) => level === 1 && x === 10 ? 2 : 0);
    assert.equal(height(10 * 128 + 100, 102), -240, "a bridge, also where it ends");
    assert.equal(height(11 * 128 + 10, 102), Perspective.getTileHeight(client, new LocalPoint(11 * 128 + 61, 12 * 128), 0), "but not from beside it");
});

test("on uneven ground an actor stands on the two halves its tile is drawn with", () => {
    const map = maps.getMap(50, 50), size = map.heightMapSize, at = (x: number, y: number) => (y + 6) * size + x + 6;
    map.heightMapData.fill(0);
    map.heightMapData[at(10, 12)] = 49;
    map.heightMapData[at(11, 12)] = 67;
    map.heightMapData[at(10, 13)] = map.heightMapData[at(11, 13)] = 49;
    map.heightMapData = withSurfaceLayers(map.heightMapData, size);
    map.heightMapData[4 * size * size + at(10, 12)] = TILE_SURFACE_PLAIN;
    const middle = new LocalPoint(10 * 128 + 64, 12 * 128 + 64);
    assert.deepEqual([Perspective.getFootprintTileHeight(client, middle, 0, 0), Perspective.getTileHeight(client, middle, 0)], [-464, -428]);
    map.heightMapData[at(11, 12)] = 49;
    map.heightMapData[at(10, 12)] = 67;
    assert.deepEqual([Perspective.getFootprintTileHeight(client, middle, 0, 0), Perspective.getTileHeight(client, middle, 0)], [-392, -428]);
    const actor = npc({ x: 3210 * 128 + 64, y: 3212 * 128 + 64 });
    near(unique(corners(actor)), onCanvas(client.sceneGeometry.npcModelPoints((actor as any).slot, index)));
});

test("the corner that sticks out between an actor's four is counted", () => {
    const map = maps.getMap(50, 50), size = map.heightMapSize;
    map.heightMapData.fill(0);
    map.heightMapData[(12 + 6) * size + 10 + 6] = 20;
    assert.equal(Perspective.getFootprintTileHeight(client, new LocalPoint(10 * 128 + 10, 12 * 128 + 10), 0, 102), -160);
});

test("how large the scene is drawn", () => {
    assert.equal(api.get3dZoom(), 640);
});

test("Hooks' draw listeners are render callbacks, each once", () => {
    const callbacks = new RenderCallbackManager(), hooks = new Hooks(callbacks), goblin = npc();
    const asked: boolean[] = [];
    const listener = (actor: Actor, ui: boolean) => { asked.push(ui); return actor !== goblin || !ui; };
    hooks.registerRenderableDrawListener(listener);
    hooks.registerRenderableDrawListener(listener);
    assert.deepEqual([callbacks.addEntity(goblin, false), callbacks.addEntity(goblin, true)], [true, false]);
    assert.deepEqual(asked, [false, true]);
    hooks.unregisterRenderableDrawListener(listener);
    assert.deepEqual([callbacks.has("addEntity"), callbacks.addEntity(goblin, true)], [false, true]);
});
