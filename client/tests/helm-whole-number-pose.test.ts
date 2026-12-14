import assert from "node:assert/strict";

import { LabelPose, LabelRig, POSE_FLOATS_PER_LABEL, needsWholeNumberPose } from "../render/player/LabelPose";
import { CacheSystem } from "../rs/cache/CacheSystem";
import { getCacheLoaderFactory } from "../rs/cache/loader/CacheLoaderFactory";
import { Model } from "../rs/model/Model";
import { loadCache, loadCacheInfos, loadCacheList } from "../scripts/cache/load-util";

const { PlayerPoseGeometry } = require("../render/webgpu/actors/actorPlayers");

// A player at a boat's helm holds a loc that is animated to meet the game's own pose of the
// hands: whole numbers, truncated after every step. The label matrices of a GPU pose are
// exact, and at the helm that puts a hand several model units away from where the game does,
// beside the tiller. Helm sequences are posed on the CPU.
const HELM = [13340, 13341, 13342, 13343, 13344, 13351, 13352, 13353, 13354, 13355, 13362, 13363, 13364, 13365, 13366];
for (const seqId of HELM) assert.ok(needsWholeNumberPose(seqId), `helm sequence ${seqId}`);
// Idle, walk, punch, and the sequences either side of each helm range.
for (const seqId of [-1, 808, 819, 422, 13339, 13345, 13350, 13356, 13361, 13367]) {
    assert.equal(needsWholeNumberPose(seqId), false, `sequence ${seqId}`);
}

// The renderers ask before building label matrices (WebGPU's here; PlayerRenderer.poseFor has
// the same line but needs a GL context to load). A pose already cached stands in for "the GPU
// path was taken".
const cached = new Float32Array(POSE_FLOATS_PER_LABEL);
const poseFor = (seqId: number, removeVertexSnapping: boolean | undefined): Float32Array | undefined =>
    PlayerPoseGeometry.prototype.poseFor.call(
        { removeVertexSnapping, poseCache: new Map([["key", cached]]) },
        "key",
        { baseModel: { faceColors3: [] } },
        { seqId, frameIdx: 0 },
    );
assert.equal(poseFor(13341, undefined), undefined, "the raft helm hold is posed on the CPU");
assert.equal(poseFor(13363, undefined), undefined);
assert.equal(poseFor(808, undefined), cached, "idle keeps its GPU pose");
// With vertex snapping removed the CPU path is exact too, so nothing is gained by it.
assert.equal(poseFor(13341, true), cached);

// The difference this is for, from the cache: gloves through the raft's helm sequences.
const cacheInfo = loadCacheList(loadCacheInfos()).latest;
const factory = getCacheLoaderFactory(cacheInfo, CacheSystem.fromFiles(cacheInfo, loadCache(cacheInfo).files));
const gloves = factory
    .getModelLoader()
    .getModel(factory.getObjTypeLoader().load(1059).maleModel)!
    .light(factory.getTextureLoader(), 64, 850, -30, -50, -30);
const rig = LabelRig.of(gloves)!;
const labels = rig.vertexLabelOf();

function worstDifference(seqId: number): number {
    const seq = factory.getSeqTypeLoader().load(seqId);
    let worst = 0;
    for (const frameId of seq.frameIds) {
        const frame = factory.getSeqFrameLoader().load(frameId);
        if (!frame) continue;
        const cpu = Model.copyAnimated(gloves, false, true);
        cpu.animate(frame, undefined, !!seq.op14);
        const gpu = new LabelPose(rig);
        gpu.animate(frame, undefined, !!seq.op14);
        const m = gpu.finish(0, 0);
        for (let v = 0; v < gloves.verticesCount; v++) {
            const o = labels[v] * POSE_FLOATS_PER_LABEL;
            if (o < 0) continue;
            const x = gloves.verticesX[v], y = gloves.verticesY[v], z = gloves.verticesZ[v];
            worst = Math.max(
                worst,
                Math.abs(m[o] * x + m[o + 1] * y + m[o + 2] * z + m[o + 3] - cpu.verticesX[v]),
                Math.abs(m[o + 4] * x + m[o + 5] * y + m[o + 6] * z + m[o + 7] - cpu.verticesY[v]),
                Math.abs(m[o + 8] * x + m[o + 9] * y + m[o + 10] * z + m[o + 11] - cpu.verticesZ[v]),
            );
        }
    }
    return worst;
}

// An idle helm keeps its authored poses: scenery smoothing turns them into a wobble.
const { EXCLUDED_SEQUENCES } = require("../game/plugins/animationsmoothing/exclusions");
for (const seqId of [13334, 13345, 13356]) assert.ok(EXCLUDED_SEQUENCES.has(seqId), `idle helm ${seqId}`);

const raft = Math.max(...[13340, 13341, 13342, 13343, 13344].map(worstDifference));
assert.ok(raft > 5, `raft helm hands differ by ${raft} model units between the two poses`);

console.log(`helm poses use whole numbers; the exact pose differs by up to ${raft.toFixed(1)} units`);
