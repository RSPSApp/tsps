import { strict as assert } from "node:assert";
import { test } from "node:test";
import type { CacheInfo } from "../rs/cache/CacheInfo";
import { LocModelType } from "../rs/config/loctype/LocModelType";
import { LocType } from "../rs/config/loctype/LocType";
import { Scene } from "../rs/scene/Scene";
import { LocLoadType, SceneBuilder, type SceneryAppearance } from "../rs/scene/SceneBuilder";
import { getIdFromTag, isEntityInteractive } from "../rs/scene/entity/EntityTag";

test("scenery appearances keep the cache loc's tag, clipping and server overrides", () => {
    const cache = { game: "oldschool", revision: 241 } as CacheInfo;
    const source = new LocType(1, cache);
    source.isInteractive = 1;
    source.clipType = 1;
    source.blocksProjectile = true;
    const appearance = new LocType(1024, cache);
    appearance.visualOnly = true;
    appearance.contourGroundType = 2;
    appearance.contourGroundParam = 320;
    const override = new LocType(2, cache);
    const definitions = new Map([source, appearance, override].map(loc => [loc.id, loc]));
    const modelInputs: Array<[number, number, number]> = [];
    let missingAppearance = false;
    const builder = new SceneBuilder(cache, {} as never, {} as never, {} as never,
        { load: (id: number) => definitions.get(id)! } as never,
        { getModel: (loc: LocType, _shape: number, _rotation: number, contour: { type: number; param: number }) => {
            modelInputs.push([loc.id, contour.type, contour.param]);
            return missingAppearance && loc === appearance ? undefined : {};
        } } as never, new Map());
    const tagIds: number[] = [];
    const collisions: unknown[][] = [];
    const scene = {
        sizeX: 8, sizeY: 8, levels: 1, tileRenderFlags: [],
        tileHeights: [Array.from({ length: 8 }, () => new Int32Array(8))],
        collisionMaps: [{ addWall: (...args: unknown[]) => collisions.push(args) }],
        newWall: (_level: number, _x: number, _y: number, _height: number, _primary: unknown, _secondary: unknown, tag: bigint) => {
            assert.equal(isEntityInteractive(tag), getIdFromTag(tag) === source.id);
            tagIds.push(getIdFromTag(tag));
        },
    };
    source.clipped = override.clipped = false;
    override.isInteractive = 0;
    // Source loc id 1, a wall at (1,2) with rotation 3.
    const data = Int8Array.from([2, 67, 3, 0, 0]);
    const locate = (id: number, position: number, attributes: number) => {
        assert.deepEqual([id, position, attributes], [1, 66, 3]);
        return appearance.id;
    };
    const decode = () => builder.decodeLocs(scene as never, data, 0, 0, LocLoadType.MODELS, locate);
    decode();
    assert.deepEqual(modelInputs.shift(), [appearance.id, 2, 320]);
    assert.deepEqual(tagIds, [source.id]);
    assert.deepEqual(collisions, [[1, 2, LocModelType.WALL, 3, true]]);

    appearance.sizeX = 2;
    decode();
    assert.equal(modelInputs.shift()?.[0], source.id);
    appearance.sizeX = 1;
    missingAppearance = true;
    decode();
    assert.deepEqual(modelInputs.splice(0), [[appearance.id, 2, 320], [source.id, source.contourGroundType, source.contourGroundParam]]);

    builder.setLocOverride(1, 2, 0, source.id, override.id);
    decode();
    assert.equal(modelInputs.shift()?.[0], override.id);
    assert.deepEqual(tagIds, [source.id, source.id, source.id, override.id]);
});

test("authored wall layout preserves game collision, original tile metadata and server loc changes", () => {
    const cache = { game: "oldschool", revision: 242 } as CacheInfo;
    const source = new LocType(1, cache);
    source.isInteractive = 0;
    const native = new LocType(1024, cache);
    native.visualOnly = true;
    native.isInteractive = 0;
    const models: number[][] = [];
    const builder = new SceneBuilder(cache, {} as never, {} as never, {} as never,
        { load: (id: number) => id === source.id ? source : native } as never,
        { getModel: (loc: LocType, shape: number, rotation: number) => {
            models.push([loc.id, shape, rotation]);
            return {};
        } } as never, new Map());
    const data = Int8Array.of(2, 67, 0, 0, 0);
    const row = { id: source.id, position: 66, attributes: 0 };
    const appearance: SceneryAppearance = Object.assign(() => undefined, {
        layout: [{
            originals: [row],
            removed: [row],
            added: [{ id: native.id, position: 66, attributes: (LocModelType.WALL_RECT_CORNER << 2) | 1 }],
        }],
    });
    const build = (edits?: SceneryAppearance, protectedTiles?: ReadonlySet<string>) => {
        const scene = new Scene(4, 8, 8);
        builder.decodeLocs(scene, data, 0, 0, LocLoadType.MODELS, edits, protectedTiles);
        return scene;
    };
    const original = build();
    models.length = 0;
    const authored = build(appearance);
    assert.deepEqual(models, [[native.id, LocModelType.WALL_RECT_CORNER, 1]]);
    assert.deepEqual(authored.collisionMaps[0].flags, original.collisionMaps[0].flags);
    assert.deepEqual(authored.scenerySourcesAt(0, 1, 2), [{ id: source.id, attributes: 0 }]);
    assert.equal(isEntityInteractive(authored.tiles[0][1][2].wall!.tag), false);

    models.length = 0;
    build(appearance, new Set(["1,2,0"]));
    assert.deepEqual(models, [[source.id, LocModelType.WALL, 0]]);

    builder.setLocOverride(1, 2, 0, source.id, source.id, 2);
    models.length = 0;
    const overridden = build(appearance);
    assert.deepEqual(models, [[source.id, LocModelType.WALL, 2]]);
    assert.equal(getIdFromTag(overridden.tiles[0][1][2].wall!.tag), source.id);
});

test("independent authored upper walls can share a column with a protected lower door", () => {
    const cache = { game: "oldschool", revision: 242 } as CacheInfo;
    const door = new LocType(1, cache);
    door.name = "Door";
    door.isInteractive = 1;
    door.actions[0] = "Open";
    const wall = new LocType(1024, cache);
    wall.visualOnly = true;
    wall.isInteractive = 0;
    const builder = new SceneBuilder(cache, {} as never, {} as never, {} as never,
        { load: (id: number) => id === door.id ? door : wall } as never, { getModel: () => ({}) } as never, new Map());
    const data = Int8Array.of(2, 67, 0, 0, 0);
    const lower = { id: door.id, position: 66, attributes: 0 };
    const upper = { id: wall.id, position: 4096 + 66, attributes: 0 };
    const build = (removed = false, samePlane = false, bridged = false) => {
        const scene = new Scene(4, 8, 8);
        if (bridged) scene.tileRenderFlags[1][1][2] = 2;
        const appearance: SceneryAppearance = Object.assign(() => undefined, {
            layout: [{
                originals: [lower],
                removed: removed ? [lower] : [],
                added: [samePlane ? { ...upper, position: lower.position } : upper],
            }],
        });
        builder.decodeLocs(scene, data, 0, 0, LocLoadType.MODELS, appearance);
        return scene;
    };
    const authored = build();
    assert.equal(getIdFromTag(authored.tiles[0][1][2].wall!.tag), door.id);
    assert.equal(getIdFromTag(authored.tiles[1][1][2]?.wall?.tag ?? 0n), wall.id);
    assert.equal(build(true).tiles[1][1][2], undefined);
    assert.equal(getIdFromTag(build(false, true).tiles[0][1][2].wall!.tag), door.id);

    builder.setLocSpawn(1, 2, 0, door.id, LocModelType.WALL, 1);
    const bridged = build(false, false, true);
    assert.equal(getIdFromTag(bridged.tiles[1][1][2].wall!.tag), door.id);
    assert.equal(bridged.visualSceneryIds.has(wall.id), false);
});
