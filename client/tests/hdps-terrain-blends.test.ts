import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import type { CacheInfo } from "../rs/cache/CacheInfo";
import { OverlayFloorType } from "../rs/config/floortype/OverlayFloorType";
import { UnderlayFloorType } from "../rs/config/floortype/UnderlayFloorType";
import { SceneBuffer } from "../render/buffer/SceneBuffer";
import { Scene } from "../rs/scene/Scene";
import { SceneTileModel } from "../rs/scene/SceneTileModel";
import type { TerrainPaint } from "../rs/scene/TerrainAppearance";
import type { TextureLoader } from "../rs/texture/TextureLoader";
import { addHdosTerrainBlends } from "../game/plugins/hdps/src/HdosTerrainBlends";
import { HDPS_DEPTH_GLSL, HDPS_DEPTH_WGSL } from "../game/plugins/hdps/src/HdpsDepth";
import { createHdpsProgram, HDPS_SCENE_SHADERS } from "../game/plugins/hdps/src/HdpsShader";
import { createMainVertexWgsl } from "../render/webgpu/shaders/main.vert.wgsl";

function terrainDepth(source: string): (clipZ: number, viewZ: number, clipW: number, projectionTranslation: number) => number {
    const body = /hdpsTerrainBlendDepth\([^]*?\{([^]*?)\n\}/.exec(source)?.[1];
    assert.ok(body, "terrain blends need a projection-depth path instead of moving their screen position");
    const projectionBody = /hdpsProjectionDepth\([^]*?\{([^]*?)\n\}/.exec(source)![1];
    const js = (code: string) => code.replace(/\bfloat (\w+)\s*=/g, "const $1 =").replace(/\blet /g, "const ");
    return new Function("clipZ", "viewZ", "clipW", "projectionTranslation",
        `const min = Math.min; function hdpsProjectionDepth(clipZ, viewZ, priority, projectionTranslation) { ${js(projectionBody)} } ${js(body)}`
    ) as any;
}

const CACHE: CacheInfo = { name: "test", game: "oldschool", revision: 242, environment: "local", timestamp: "", size: 0 };

function overlay(id: number, priority: number, blend = true): OverlayFloorType {
    const floor = new OverlayFloorType(id, CACHE);
    floor.primaryRgb = 0x716550;
    floor.textureId = 10000 + id;
    floor.textureBrightness = priority;
    floor.blendTexture = blend;
    floor.post();
    return floor;
}

function texturedUnderlay(textureId: number): UnderlayFloorType {
    const floor = new UnderlayFloorType(textureId, CACHE);
    floor.visualTexture = { id: textureId, size: 128 };
    return floor;
}

function terrain(level = 0) {
    const scene = new Scene(4, 6, 6);
    const paints = new Map<number, TerrainPaint>();
    const underlay = new UnderlayFloorType(14, CACHE);
    const paintAt = (plane: number, x: number, z: number) =>
        plane === level && x >= 0 && x < scene.sizeX && z >= 0 && z < scene.sizeY ? paints.get(x * scene.sizeY + z) : undefined;
    const add = (x: number, z: number, overlay?: OverlayFloorType, shape = 0, rotation = 0, floor = underlay,
        heights: readonly [number, number, number, number] = [0, -32, -64, -32]) => {
        const model = new SceneTileModel(overlay ? shape + 1 : 0, rotation, overlay?.textureId ?? -1, x, z,
            ...heights, 96, 96, 96, 96, 8284, 8284, 8284, 8284, 7728, 7728, 0, 0);
        model.applySurfaceTextures(floor.visualTexture);
        scene.newTileModel(level, x, z, model);
        paints.set(x * scene.sizeY + z, { underlay: floor, overlay, shape, rotation });
        return model;
    };
    return { scene, paintAt, add };
}

test("a north neighbor uses the authored edge mask and follows a sloped host floor", () => {
    const { scene, paintAt, add } = terrain();
    const target = add(2, 2);
    const source = add(2, 3, overlay(3, 8), 1, 1);
    addHdosTerrainBlends(scene, paintAt);
    const fades = target.visualBlendFaces!;
    const vertices = fades.flat();
    assert.ok(vertices.length);
    assert.ok(vertices.some(v => v.x === 256 && v.z === 384 && v.alpha === 255), "northwest is covered");
    assert.ok(vertices.some(v => v.x === 320 && v.z === 384 && v.alpha === 0), "the authored half-edge fades out");
    assert.ok(vertices.every(v => v.x !== 384 || v.z !== 384 || v.alpha === 0), "northeast is not covered");
    assert.ok(vertices.every(v => v.y === Math.floor(-(v.x + v.z - 512) / 4)));
    assert.ok(vertices.every(v => v.textureId === 10003 && v.visualLight === 74));
    assert.equal(target.faces.length, 2);

    const buffer = new SceneBuffer({} as TextureLoader, new Map([[10003, 17]]), 32, false, false, true);
    buffer.addTerrain(scene, 1, 0, 4);
    const elements = vertices.length + 3 * source.visualBlendFaces!.length;
    assert.ok(buffer.drawCommandsAlpha.some(command => command.elements === elements));
    assert.ok(buffer.drawCommandsLodAlpha.some(command => command.elements === elements));
    assert.equal(buffer.drawCommandsInteractAlpha.length, 0);
    assert.ok(buffer.usedTextureIds.has(10003));
});

test("roof cutaway keeps native terrain fades with their upper-plane tiles at both LODs", () => {
    const { scene, paintAt, add } = terrain(1);
    add(2, 2);
    add(2, 3, overlay(3, 8), 1, 1);
    addHdosTerrainBlends(scene, paintAt);
    const buffer = new SceneBuffer({} as TextureLoader, new Map([[10003, 17]]), 32, false, false, true, undefined, true);
    buffer.addTerrain(scene, 1, 3, 4);
    assert.equal(buffer.vertexBuf.stride, 20);
    for (const list of [buffer.drawCommandsAlpha, buffer.drawCommandsLodAlpha]) {
        assert.ok(list.length > 0);
        assert.ok(list.every(command => command.instances[0].level === 1 && buffer.createDrawRange(command).roofTile));
        assert.ok(list.some(command => command.roofTile?.join(",") === "1,1"));
    }
    assert.equal(buffer.drawCommandsInteractAlpha.length, 0);
});

test("diagonal fades use the diagonal tile's own corner through every shape and rotation", () => {
    const corners = [[1, 1], [-1, 1], [-1, -1], [1, -1]] as const;
    for (const [dx, dz] of corners) for (let shape = 0; shape < 12; shape++) for (let rotation = 0; rotation < 4; rotation++) {
        const { scene, paintAt, add } = terrain();
        const target = add(2, 2);
        add(2 + dx, 2); add(2, 2 + dz);
        const source = add(2 + dx, 2 + dz, overlay(3, 8), shape, rotation);
        const x = (dx > 0 ? 3 : 2) * 128, z = (dz > 0 ? 3 : 2) * 128;
        // Independent geometry oracle: the diagonal may paint this corner only
        // when its own authored opaque overlay actually reaches that corner.
        const covered = source.faces.some(face => face.isOverlay && face.vertices.some(vertex => vertex.x === x && vertex.z === z));
        addHdosTerrainBlends(scene, paintAt);
        const actual = target.visualBlendFaces?.flat().some(vertex => vertex.textureId === 10003 && vertex.x === x && vertex.z === z && vertex.alpha! > 0) ?? false;
        assert.equal(actual, covered, `diagonal ${dx},${dz} shape ${shape}/${rotation} must qualify its own corner`);
    }
});

test("unrelated cardinal overlay shapes cannot suppress a covered diagonal corner", () => {
    for (let shape = 0; shape < 12; shape++) for (let rotation = 0; rotation < 4; rotation++) {
        const { scene, paintAt, add } = terrain();
        const target = add(2, 2);
        add(2, 3, overlay(1, 1, false), shape, rotation);
        add(3, 2, overlay(1, 1, false), shape, rotation);
        add(3, 3, overlay(3, 8));
        addHdosTerrainBlends(scene, paintAt);
        assert.ok(target.visualBlendFaces?.flat().some(vertex => vertex.textureId === 10003 && vertex.x === 384 && vertex.z === 384 && vertex.alpha === 255),
            `cardinal shape ${shape}/${rotation} must not decide the diagonal's coverage`);
    }
});

test("clipped fades stay on nonplanar shaped floor triangles after integer vertex packing", () => {
    const cross = (a: { x: number; z: number }, b: { x: number; z: number }, p: { x: number; z: number }) =>
        (b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x);
    let checked = 0;
    for (let shape = 0; shape < 12; shape++) for (let rotation = 0; rotation < 4; rotation++) {
        for (const heights of [[0, -8, -72, -16], [0, -128, -16, -40], [-32, -56, -8, -144]] as const) {
            const { scene, paintAt, add } = terrain();
            const target = add(2, 2, overlay(1, 1, false), shape, rotation, undefined, heights);
            add(2, 3, overlay(3, 8), 9, 1);
            add(3, 2, overlay(3, 8), 6, 2);
            addHdosTerrainBlends(scene, paintAt);
            const buffer = new SceneBuffer({} as TextureLoader, new Map(), 64, false, false, true);
            buffer.addTerrainTile(scene.tiles[0][2][2]!, 0, 0, undefined, 0, true);
            const packedPositions = buffer.indices.toArray().map(index => {
                const at = index * buffer.vertexBuf.stride;
                return [(buffer.vertexBuf.view.getUint32(at, true) >>> 17) - 16384,
                    16384 - (buffer.vertexBuf.view.getUint32(at + 4, true) & 32767),
                    (buffer.vertexBuf.view.getUint32(at + 8, true) >>> 17) - 16384];
            });
            assert.deepEqual(packedPositions, (target.visualBlendFaces ?? []).flat().map(({ x, y, z }) => [x, y, z]),
                "the production integer world layout must preserve the clipped fade positions exactly");
            for (const fade of target.visualBlendFaces ?? []) for (const weights of [[1, 0, 0], [0, 1, 0], [0, 0, 1],
                [1 / 3, 1 / 3, 1 / 3], [0.5, 0.25, 0.25], [0.25, 0.5, 0.25], [0.25, 0.25, 0.5]]) {
                const point = { x: 0, y: 0, z: 0 };
                for (let i = 0; i < 3; i++) {
                    point.x += fade[i].x * weights[i]; point.y += fade[i].y * weights[i]; point.z += fade[i].z * weights[i];
                }
                const floors = target.faces.filter(({ vertices: [a, b, c] }) =>
                    cross(a, b, point) >= -1e-8 && cross(b, c, point) >= -1e-8 && cross(c, a, point) >= -1e-8);
                assert.ok(floors.length, "rounded fade intersections must remain inside the host floor");
                for (const { vertices: [a, b, c] } of floors) {
                    const y = (cross(b, c, point) * a.y + cross(c, a, point) * b.y + cross(a, b, point) * c.y) / cross(a, b, c);
                    assert.ok(point.y <= y + 1e-8, `fade sinks into shape ${shape}/${rotation} by ${point.y - y} model units`);
                }
                checked++;
            }
        }
    }
    assert.ok(checked > 1000);
});

test("packed terrain fade layers retain native depth separation through the full draw distance", () => {
    const { scene, paintAt, add } = terrain();
    add(2, 2, undefined, 0, 0, texturedUnderlay(10009));
    add(3, 2, undefined, 0, 0, texturedUnderlay(10001));
    addHdosTerrainBlends(scene, paintAt);
    const buffer = new SceneBuffer({} as TextureLoader, new Map([[10001, 1], [10009, 2]]), 64, false, false, true);
    buffer.addTerrain(scene, 1, 0, 4);
    const alpha = buffer.drawCommandsAlpha[0];
    assert.ok(alpha?.elements, "exercise the real terrain fade upload");
    const vertices = buffer.indices.toArray().slice(alpha.offset / 4, alpha.offset / 4 + alpha.elements).map(index => {
        const at = index * buffer.vertexBuf.stride;
        const a = buffer.vertexBuf.view.getUint32(at, true), b = buffer.vertexBuf.view.getUint32(at + 4, true);
        const c = buffer.vertexBuf.view.getUint32(at + 8, true);
        assert.equal((c >>> 6) & 7, 1, "only the fade layer carries the terrain bias marker");
        return [(a >>> 17) - 16384, 16384 - (b & 32767), (c >>> 17) - 16384];
    });
    const near = 0.1, far = 4096, translation = 2 * far * near / (near - far);
    const projectionZ = (far + near) / (near - far), depth24 = 0xffffff;
    for (const source of [HDPS_DEPTH_GLSL, HDPS_DEPTH_WGSL]) {
        const depth = terrainDepth(source);
        for (const distance of [2, 5, 20, 48, 64, 96, 128, 192, 256]) for (let yaw = 0; yaw < 32; yaw++) {
            const angle = yaw * Math.PI / 16;
            for (const [x, y, z] of vertices) {
                const viewZ = -distance - (Math.sin(angle) * x + Math.cos(angle) * z + y / 4) / 128;
                if (viewZ > -1) continue;
                const w = -viewZ, clipZ = projectionZ * viewZ + translation;
                const actual = depth(clipZ, viewZ, w, translation);
                // Independent native matrix oracle: terrain overlays are 0.5 source
                // shift units ahead of their underlay, not 0.001 browser view units.
                const shift = -0.5 * 1.5, ratio = 6144 / (6144 + shift);
                const nativeZ = projectionZ - ((1 - ratio) ** 2) * translation * 128 / shift;
                const expected = nativeZ * viewZ + translation * ratio ** 2;
                const expectedWithPrecisionGuard = Math.min(expected, clipZ - w * 4 / depth24);
                assert.ok(Math.abs(actual - expectedWithPrecisionGuard) < 1e-12);
                const baseDepth = Math.round((clipZ / w * 0.5 + 0.5) * depth24);
                const fadeDepth = Math.round((actual / w * 0.5 + 0.5) * depth24);
                assert.ok(fadeDepth <= baseDepth - 2, `fade must stay above its host floor at ${distance} tiles`);
            }
        }
    }
});

test("both generated scene shaders apply terrain fade depth before computing lighting positions", () => {
    const root = path.resolve(__dirname, "../render/shaders");
    const [glsl] = createHdpsProgram([fs.readFileSync(path.join(root, "main.vert.glsl"), "utf8"),
        fs.readFileSync(path.join(root, "main.frag.glsl"), "utf8")]);
    assert.match(glsl, /vec4 hdpsTerrainViewPos = viewPos;\s*uint fp = vertex.priority/);
    assert.match(glsl, /if \(u_hdEnabled && u_hdpsNativeGeometry && modelInfo.contourGround == 3\.0 && modelInfo.priority == 0u && vertex.priority == 1u\)/);
    assert.match(glsl, /viewPos = hdpsTerrainViewPos;\s*gl_Position = u_projectionMatrix \* viewPos;\s*gl_Position\.z = hdpsTerrainBlendDepth/);
    assert.ok(glsl.lastIndexOf("gl_Position.z = hdpsTerrainBlendDepth") < glsl.lastIndexOf("v_hdPosition ="));

    const wgsl = createMainVertexWgsl(HDPS_SCENE_SHADERS);
    assert.match(wgsl, /if \(modelInfo.contourGround == 3\.0 && modelInfo.priority == 0u && vertex.priority == 1u\)/);
    assert.match(wgsl, /out.position = vec4<f32>\(terrainClip.xy, \(terrainDepth \+ terrainClip.w\) \* 0.5, terrainClip.w\)/);
    assert.ok(wgsl.indexOf("let terrainDepth = hdpsTerrainBlendDepth") < wgsl.indexOf("out.v_hdPosition ="));
});

test("overlay priority orders overlapping fades and protects a stronger surface or pit", () => {
    const { scene, paintAt, add } = terrain();
    const target = add(2, 2, overlay(1, 1, false));
    const stronger = add(3, 3, overlay(9, 20, false));
    const pit = add(1, 2);
    pit.floorHoleRimY = 0;
    add(2, 3, overlay(4, 8));
    add(3, 2, overlay(2, 5));
    add(1, 3, overlay(3, 14, false));
    addHdosTerrainBlends(scene, paintAt);
    assert.deepEqual([...new Set(target.visualBlendFaces?.map(face => face[0].textureId))], [10002, 10004]);
    assert.equal(stronger.visualBlendFaces, undefined);
    assert.equal(pit.visualBlendFaces, undefined);
});

test("underlay corners choose the lowest base and layer higher materials below opaque overlays", () => {
    const { scene, paintAt, add } = terrain();
    const low = texturedUnderlay(10001), high = texturedUnderlay(10009), middle = texturedUnderlay(10005);
    const target = add(2, 2, undefined, 0, 0, high);
    add(3, 2, undefined, 0, 0, low);
    add(3, 3, undefined, 0, 0, low);
    add(2, 3, undefined, 0, 0, middle);
    const opaque = add(1, 2, overlay(11, 15, false), 0, 0, high);
    addHdosTerrainBlends(scene, paintAt);

    assert.ok(target.faces.flatMap(face => face.vertices).every(vertex => vertex.textureId === 10001));
    const fades = target.visualBlendFaces!.flat();
    for (const [textureId, expected] of [[10005, [255, 0, 0, 255]], [10009, [255, 0, 0, 0]]] as const) {
        const vertices = fades.filter(vertex => vertex.textureId === textureId);
        [[256, 256], [384, 256], [384, 384], [256, 384]].forEach(([x, z], i) => {
            // A triangle where all three alphas are zero is omitted.
            assert.equal(vertices.find(vertex => vertex.x === x && vertex.z === z)?.alpha ?? 0, expected[i]);
        });
    }
    assert.equal(opaque.visualBlendFaces, undefined);
    assert.ok(opaque.faces.flatMap(face => face.vertices).every(vertex => vertex.textureId === 10011));
});

test("a sparse north corner falls back to its western neighbor over an untextured base", () => {
    const { scene, paintAt, add } = terrain();
    const target = add(2, 2);
    add(1, 3, undefined, 0, 0, texturedUnderlay(10001));
    addHdosTerrainBlends(scene, paintAt);
    assert.ok(target.visualBlendFaces?.flat().some(v => v.x === 256 && v.z === 384 && v.alpha === 255));
    assert.ok(target.faces.flatMap(face => face.vertices).every(vertex => vertex.textureId === -1));
});

test("a shaped overlay fades along its own rotated edge into an existing underlay", () => {
    const { scene, paintAt, add } = terrain();
    const striped = add(2, 2, overlay(3, 8), 6, 1);
    const concave = add(4, 1, overlay(3, 8), 9);
    const flat = add(4, 4, overlay(3, 8));
    const bare = add(1, 4, overlay(3, 8), 6, 1);
    addHdosTerrainBlends(scene, (plane, x, z) => {
        const paint = paintAt(plane, x, z);
        return paint && x === 1 && z === 4 ? { ...paint, underlay: undefined } : paint;
    });
    const vertices = striped.visualBlendFaces?.flat() ?? [];
    assert.ok(vertices.length);
    assert.ok(vertices.every(v => v.z <= 320 && v.textureId === 10003));
    for (const x of [256, 384]) {
        assert.ok(vertices.some(v => v.x === x && v.z === 320 && v.alpha === 255));
        assert.ok(vertices.some(v => v.x === x && v.z === 256 && v.alpha === 0));
    }
    assert.ok(concave.visualBlendFaces?.flat().some(v => v.x === 608 && v.z === 160 && v.alpha === 0));
    assert.ok(concave.visualBlendFaces?.flat().some(v => v.x === 576 && v.z === 224 && v.alpha === 255));
    assert.equal(flat.visualBlendFaces, undefined);
    assert.equal(bare.visualBlendFaces, undefined);
});
