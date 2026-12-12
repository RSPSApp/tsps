import assert from "node:assert/strict";

import { CacheSystem } from "../rs/cache/CacheSystem";
import { getCacheLoaderFactory } from "../rs/cache/loader/CacheLoaderFactory";
import { EquipmentSlot } from "../rs/config/player/Equipment";
import { PlayerAppearance } from "../rs/config/player/PlayerAppearance";
import { PlayerModelLoader } from "../rs/config/player/PlayerModelLoader";
import { Model } from "../rs/model/Model";
import { loadCache, loadCacheInfos, loadCacheList } from "../scripts/cache/load-util";

// Issue 7768: a med helm keeps the jaw kit, and the type B jaw shares vertex positions with the
// helm's face. The jaw was merged first, so those helm vertices took the jaw's animation labels.
// That left no vertex on labels 2 and 3, whose centre is the head's pivot, so the head swung
// around the model's origin. The helm (composition slot 0) must claim them over the jaw (11).
const HEAD_PIVOT_LABELS = [2, 3];
const cacheInfo = loadCacheList(loadCacheInfos()).latest;
const factory = getCacheLoaderFactory(cacheInfo, CacheSystem.fromFiles(cacheInfo, loadCache(cacheInfo).files));
const idkTypeLoader = factory.getIdkTypeLoader();
const objTypeLoader = factory.getObjTypeLoader();
const modelLoader = factory.getModelLoader();
const loader = new PlayerModelLoader(idkTypeLoader, objTypeLoader, modelLoader, factory.getTextureLoader());
const idle = factory.getSeqTypeLoader().load(808);
const frames = factory.getSeqFrameLoader();

const edge = (model: Model, a: number, b: number) =>
    Math.hypot(
        model.verticesX[a] - model.verticesX[b],
        model.verticesY[a] - model.verticesY[b],
        model.verticesZ[a] - model.verticesZ[b],
    );

for (const helmId of [1139, 1147, 1149, 10828]) {
    const helm = objTypeLoader.load(helmId);
    for (const [body, appearance] of [
        ["type A", PlayerAppearance.defaultMale(idkTypeLoader)],
        ["type B", PlayerAppearance.defaultFemale(idkTypeLoader)],
    ] as const) {
        const equip = new Array(14).fill(-1);
        equip[EquipmentSlot.HEAD] = helmId;
        const model = loader.buildStaticModelFromEquipment(appearance, equip)!;
        assert.ok(model, `${helm.name} ${body}: the player model builds`);

        const labels = new Int32Array(model.verticesCount).fill(-1);
        model.vertexLabels.forEach((vertices, label) => vertices.forEach((v) => (labels[v] = label)));

        assert.ok(
            HEAD_PIVOT_LABELS.some((label) => model.vertexLabels[label]?.length),
            `${helm.name} ${body}: the head keeps its pivot vertices`,
        );

        // The helm's faces are appended after the body kits.
        const ids = (body === "type A"
            ? [helm.maleModel, helm.maleModel1, helm.maleModel2]
            : [helm.femaleModel, helm.femaleModel1, helm.femaleModel2]
        ).filter((id) => id !== -1);
        const parts = ids.map((id) => modelLoader.getModel(id)!);
        const helmStart = model.faceCount - parts.reduce((sum, part) => sum + part.faceCount, 0);
        const own = new Map<string, number>();
        let face = helmStart;
        for (const part of parts) {
            for (let f = 0; f < part.faceCount; f++, face++) {
                for (const [from, to] of [
                    [part.indices1[f], model.indices1[face]],
                    [part.indices2[f], model.indices2[face]],
                    [part.indices3[f], model.indices3[face]],
                ]) {
                    const key = `${part.verticesX[from]},${part.verticesY[from]},${part.verticesZ[from]}`;
                    if (!own.has(key)) own.set(key, part.vertexSkins![from]);
                    assert.equal(labels[to], own.get(key), `${helm.name} ${body}: helm vertex ${key} keeps its label`);
                }
            }
        }

        let worst = 0;
        for (const frameId of idle.frameIds!) {
            const posed = Model.copyAnimated(model, true, true, true);
            posed.animate(frames.load(frameId)!, undefined, idle.op14);
            for (let f = helmStart; f < model.faceCount; f++) {
                const [a, b, c] = [model.indices1[f], model.indices2[f], model.indices3[f]];
                for (const [p, q] of [[a, b], [b, c], [c, a]]) {
                    worst = Math.max(worst, Math.abs(edge(posed, p, q) - edge(model, p, q)));
                }
            }
        }
        console.log(`${helm.name} ${body}: largest helm edge change while idle ${worst.toFixed(2)}`);
        assert.ok(worst < 4, `${helm.name} ${body}: the idle animation stretches a helm edge by ${worst.toFixed(2)}`);
    }
}

console.log("player helmet jaw animation ok");
