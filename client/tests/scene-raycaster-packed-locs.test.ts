import assert from "node:assert/strict";

// PicoGL expects a browser global when SceneRaycaster imports WebGLMapSquare.
(globalThis as any).self = globalThis;
const { SceneRaycaster } = require("../game/scene/SceneRaycaster");
const { Ray } = require("../game/math/Raycast");
const { WebGLMapSquare } = require("../render/WebGLMapSquare");
const { mat4, vec3 } = require("gl-matrix");

/**
 * The hover raycast reads a map square's packed loc arrays (ids and type/rotations per tile at
 * offsets[i]..offsets[i + 1]) instead of calling getLocIdsAtLocal and getLocTypeRotsAtLocal for
 * each of the ~800 anchors it visits. Both ways must pick exactly the same locs, with the same
 * type/rotation and the same wall-decoration displacement.
 */
const BASE_X = 3200;
const BASE_Y = 3392;
const SPAN = 64;
const LEVELS = 4;
const WALL_DECORATION_OUTSIDE = 5;

let seed = 777;
const random = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);

// A scene as dense as Varrock: most tiles hold locs, most locs cannot be interacted with.
const offsetsByLevel: Uint32Array[] = [];
const idsByLevel: Int32Array[] = [];
const typeRotsByLevel: Uint8Array[] = [];
for (let level = 0; level < LEVELS; level++) {
    const offsets = new Uint32Array(SPAN * SPAN + 1);
    const ids: number[] = [];
    const typeRots: number[] = [];
    for (let tile = 0; tile < SPAN * SPAN; tile++) {
        offsets[tile] = ids.length;
        const count = random() < 0.27 ? 0 : 1 + Math.floor(random() * 3);
        for (let i = 0; i < count; i++) {
            ids.push(Math.floor(random() * 400));
            // Some tiles pair a wall (type 0) with an outside wall decoration (type 5).
            const type = i === 0 && random() < 0.2 ? 0 : i === 1 && random() < 0.5 ? WALL_DECORATION_OUTSIDE : 10;
            typeRots.push(type | (Math.floor(random() * 4) << 6));
        }
    }
    offsets[SPAN * SPAN] = ids.length;
    offsetsByLevel.push(offsets);
    idsByLevel.push(Int32Array.from(ids));
    // Level 3's type/rotations are cut short: both ways read them as none (NORMAL).
    typeRotsByLevel.push(Uint8Array.from(level === 3 ? typeRots.slice(0, typeRots.length >> 1) : typeRots));
}

let idCalls = 0;
let typeRotCalls = 0;
const realGetIds = WebGLMapSquare.prototype.getLocIdsAtLocal;
const realGetTypeRots = WebGLMapSquare.prototype.getLocTypeRotsAtLocal;

/** A map square shaped like the renderers' own: packed arrays and the getters on its class. */
class PackedSquare {
    id = 77;
    mapX = BASE_X / 64;
    mapY = BASE_Y / 64;
    interactionPlane = -1;
    farOnly = false;
    tileLocOffsetsByLevel = offsetsByLevel;
    tileLocIdsByLevel = idsByLevel;
    tileLocTypeRotByLevel = typeRotsByLevel;
    locIdsAtLocalBuffer: number[] = [];
    locTypeRotsAtLocalBuffer: number[] = [];
    getRenderBaseTileX() { return BASE_X; }
    getRenderBaseTileY() { return BASE_Y; }
    getRenderBaseWorldX() { return BASE_X; }
    getRenderBaseWorldY() { return BASE_Y; }
    getLocalTileSpan() { return SPAN; }
    getTileRenderFlag() { return 0; }
    getLocIdsAtLocal(level: number, x: number, y: number) {
        idCalls++;
        return realGetIds.call(this, level, x, y);
    }
    getLocTypeRotsAtLocal(level: number, x: number, y: number) {
        typeRotCalls++;
        return realGetTypeRots.call(this, level, x, y);
    }
}

/** The same square read through its getters: a map that replaces them is never read packed. */
function throughGetters(square: PackedSquare) {
    const proto = PackedSquare.prototype;
    (square as any).getLocIdsAtLocal = (l: number, x: number, y: number) => proto.getLocIdsAtLocal.call(square, l, x, y);
    (square as any).getLocTypeRotsAtLocal = (l: number, x: number, y: number) => proto.getLocTypeRotsAtLocal.call(square, l, x, y);
    return square;
}

function picker(square: PackedSquare) {
    const raycaster = new SceneRaycaster({
        visibleMapCount: 1, visibleMaps: [square], worldEntityMapIds: new Set(),
    }, {
        renderDistance: 100, clientPlugins: { gpuSettings: () => undefined },
        groundItems: { getStacksAt: () => [] }, npcEcs: { queryByMap: () => [] },
        playerEcs: { getIndexForServerId: () => undefined, size: () => 0 },
        camera: { viewMatrix: mat4.create() },
        // A wall's decoration displacement depends on the wall's id.
        locTypeLoader: { load: (id: number) => ({ id, decorDisplacement: 8 + (id % 24) }) },
    });
    raycaster.sampleHeightAt = () => 0;
    // One loc in three has an option; the rest are scenery the hover skips.
    raycaster.getResolvedLocType = (id: number) => ({ id, actions: id % 3 === 0 ? ["Use"] : [], sizeX: 1 + (id % 2), sizeY: 1 });
    raycaster.rayMissesLocFootprint = () => false;
    // A hit's distance encodes everything the loc's placement is built from.
    raycaster.intersectLocModel = (_r: unknown, _m: number, type: { id: number }, modelType: number,
        rotation: number, entityX: number, entityZ: number) =>
        type.id / 1000 + modelType / 1e5 + rotation / 1e6 + entityX / 1e9 + entityZ / 1e12;
    return raycaster;
}

const packed = new PackedSquare();
const viaGetters = throughGetters(new PackedSquare());
const packedPicker = picker(packed);
const gettersPicker = picker(viaGetters);

let totalHits = 0;
let decorated = 0;
for (let i = 0; i < 300; i++) {
    const origin = vec3.fromValues(BASE_X + random() * SPAN, -8 - random() * 12, BASE_Y + random() * SPAN);
    const direction = vec3.normalize(vec3.create(), [random() * 2 - 1, 0.3 + random(), random() * 2 - 1]);
    const ray = new Ray(origin, direction);
    for (const options of [{ maxDistance: 30, basePlane: 0 }, { maxDistance: 30 }, { maxDistance: 30, locPlaneLimit: 2 },
        { maxDistance: 30, basePlane: 0, roofHover: true }]) {
        idCalls = 0;
        typeRotCalls = 0;
        const fast = packedPicker.raycast(ray, options);
        assert.equal(idCalls + typeRotCalls, 0, "a packed square is read without its getters");
        const slow = gettersPicker.raycast(ray, options);
        assert.deepEqual(fast, slow, `ray ${i} ${JSON.stringify(options)} picks the same locs both ways`);
        if (!options.roofHover) {
            assert.ok(typeRotCalls < idCalls, "type/rotations are fetched only for anchors with a loc worth testing");
        }
        totalHits += fast.length;
        decorated += fast.filter((hit: any) => (hit.locTypeRot & 0x3f) === WALL_DECORATION_OUTSIDE).length;
    }
}
assert.ok(totalHits > 1000, `the rays pick plenty of locs (${totalHits})`);
assert.ok(decorated > 50, `including wall decorations, placed by their wall (${decorated})`);

console.log("Hover raycast reads packed locs exactly as through the getters");
