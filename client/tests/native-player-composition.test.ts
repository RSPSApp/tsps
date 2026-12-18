import assert from "node:assert/strict";
import { test } from "node:test";

import { ObjType } from "../rs/config/objtype/ObjType";
import { PlayerAppearance } from "../rs/config/player/PlayerAppearance";
import { PlayerModelLoader } from "../rs/config/player/PlayerModelLoader";
import { ModelData } from "../rs/model/ModelData";

const info: any = { name: "test", game: "oldschool", revision: 242 };

function triangle(y: number, versioned: boolean, native = true): ModelData {
    const data = Object.assign(new ModelData(), {
        verticesCount: 3, usedVertexCount: 3, faceCount: 1, textureFaceCount: 0,
        verticesX: Int32Array.of(0, 12, -12), verticesY: Int32Array.of(y, y - 20, y - 30),
        verticesZ: Int32Array.of(0, 10, 10),
        indices1: Int32Array.of(0), indices2: Int32Array.of(1), indices3: Int32Array.of(2),
        vertexSkins: Int32Array.of(8, 8, 8), faceColors: Uint16Array.of(1000),
        sourceVersion: versioned ? 15 : -1,
    });
    if (native) data.faceDepthPriorities = Int8Array.of(0);
    return data;
}

function compose(parts: Array<() => ModelData>, groups: number[][]): any {
    const items = groups.map((models, index) => Object.assign(new ObjType(index, info), {
        maleModel: models[0], maleModel1: models[1] ?? -1, maleModel2: models[2] ?? -1,
        femaleModel: models[0], femaleModel1: models[1] ?? -1, femaleModel2: models[2] ?? -1,
    }));
    const loader = new PlayerModelLoader({} as any, {} as any,
        { getModel: (id: number) => parts[id]() } as any, {} as any);
    const appearance = new PlayerAppearance(1, [], new Array(7).fill(-1));
    return loader.buildStaticModel(appearance, items);
}

test("mixed native player components use the source version alignment before welding and skinning", () => {
    // The real female Ancient d'hide torso has a version15 waist at -125,
    // while native legacy chaps meet at -119. The desktop aligns versioned
    // composition components by +6 only when both formats are present.
    const model = compose([() => triangle(-125, true), () => triangle(-119, false)], [[0], [1]]);
    assert.equal(model.verticesCount, 3, "the compatible torso and leg boundary must weld into one animated seam");
    assert.deepEqual(Array.from(model.verticesY.subarray(0, model.verticesCount)), [-119, -139, -149]);
    assert.deepEqual(Array.from(model.vertexLabels[8]), [0, 1, 2]);
});

test("native wearable subparts align internally before the complete item joins player composition", () => {
    const allVersioned = compose([
        () => triangle(-125, true), () => triangle(-119, false), () => triangle(-125, true),
    ], [[0, 1], [2]]);
    assert.equal(allVersioned.verticesCount, 3,
        "a legacy subpart moves -6 inside its versioned wearable even when every completed component is versioned");
    assert.deepEqual(Array.from(allVersioned.verticesY.subarray(0, allVersioned.verticesCount)), [-125, -145, -155]);
    const mixed = compose([
        () => triangle(-125, true), () => triangle(-119, false), () => triangle(-119, false),
    ], [[0, 1], [2]]);
    assert.equal(mixed.verticesCount, 3, "the completed versioned item moves +6 when paired with a legacy component");
    assert.deepEqual(Array.from(mixed.verticesY.subarray(0, mixed.verticesCount)), [-119, -139, -149]);
});

test("native body kits participate in the same component compatibility rule as equipment", () => {
    const torso = triangle(-125, true), legs = triangle(-119, false);
    const item = Object.assign(new ObjType(1, info), { femaleModel: 1 });
    const loader = new PlayerModelLoader({ load: () => ({ modelIds: [0] }) } as any, {} as any,
        { getModel: (id: number) => id === 0 ? torso : legs } as any, {} as any);
    const model = loader.buildStaticModel(new PlayerAppearance(1, [], [-1, -1, 0, -1, -1, -1, -1]), [item])!;
    assert.equal(model.verticesCount, 3, "a versioned body kit and legacy equipment must weld before animation");
    assert.deepEqual(Array.from(model.verticesY.subarray(0, model.verticesCount)), [-119, -139, -149]);
});

test("same-format native composition and ordinary OSRS models keep their authored positions", () => {
    for (const versioned of [false, true]) {
        const y = versioned ? -125 : -119;
        const model = compose([() => triangle(y, versioned), () => triangle(y, versioned)], [[0], [1]]);
        assert.equal(model.verticesCount, 3);
        assert.deepEqual(Array.from(model.verticesY.subarray(0, model.verticesCount)), [y, y - 20, y - 30]);
    }
    const vanilla = compose([() => triangle(-125, true, false), () => triangle(-119, false, false)], [[0], [1]]);
    assert.equal(vanilla.verticesCount, 6, "native compatibility rules must never reposition ordinary OSRS gear");
    assert.ok(Array.from(vanilla.verticesY).includes(-125) && Array.from(vanilla.verticesY).includes(-119));
});

test("optional source model versions remain distinct from the decoder layout version", () => {
    const legacy = new Int8Array(23); legacy[21] = legacy[22] = -1;
    const versioned = new Int8Array(24); versioned[0] = 15; versioned[6] = 8;
    versioned[22] = versioned[23] = -1;
    const old = ModelData.decode(legacy), modern = ModelData.decode(versioned);
    assert.equal((old as any).sourceVersion, -1);
    assert.equal((modern as any).sourceVersion, 15);
    assert.equal((modern.copy() as any).sourceVersion, 15, "model copies preserve native compatibility metadata");
    assert.equal((ModelData.copyFrom(modern, true, true, true, true) as any).sourceVersion, 15);
    assert.equal((ModelData.merge([old, modern], 2) as any).sourceVersion, 15,
        "a composed item retains the highest optional source version");
});
