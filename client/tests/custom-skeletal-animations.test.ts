// A custom skeletal animation, as the server checks and sends it (server/plugins/world/CustomAnimationFiles.cjs), moves bones in the
// client's own code.
import assert from "assert";
import { mat4, vec3 } from "gl-matrix";
import { createRequire } from "module";

import { CustomAnimationRegistry } from "../custom/animations/CustomAnimationRegistry";
import { SeqType } from "../rs/config/seqtype/SeqType";
import { ByteBuffer } from "../rs/io/ByteBuffer";
import { Dat2SeqBase } from "../rs/model/seq/SeqBase";
import { IndexSkeletalSeqLoader } from "../rs/model/skeletal/SkeletalSeqLoader";

const load = createRequire(__filename);
const Files = load("../../server/plugins/world/CustomAnimationFiles.cjs");
const { skeletalFiles } = load("../../server/tests/helpers/skeletal-animation.cjs");

const info = { name: "test", game: "oldschool", environment: "live", revision: 241, timestamp: "", size: 0 } as any;
const GROUP = 30007;

// More than one piece, sent in parts.
const files = skeletalFiles({ curves: 700 });
const row = Files.animationRow(Files.animationFiles(files, "wave", { getFrameMapData: () => undefined }), 50000, "wave", GROUP);
const [[first, piece], ...rest] = Object.entries(row.frames);
assert.ok(rest.length > 0);
CustomAnimationRegistry.register({ ...row, frames: { [first]: piece }, parts: 2 });
assert.equal(CustomAnimationRegistry.keyframes(GROUP), undefined, "nothing plays until every part is here");
CustomAnimationRegistry.register({ kind: "frames", id: 50000, group: GROUP, part: 1, frames: Object.fromEntries(rest) as Record<string, string> });
assert.ok(Buffer.from(CustomAnimationRegistry.keyframes(GROUP)!).equals(files.get("keyframes.dat")));

const type = new SeqType(50000, info);
type.decode(new ByteBuffer(Int8Array.from(Buffer.from(CustomAnimationRegistry.seq(50000)!, "base64"))));
assert.deepEqual([type.skeletalId, type.skeletalStart, type.skeletalEnd], [GROUP << 16, 0, 50]);

const loader = new IndexSkeletalSeqLoader(
    { getArchive: () => { throw new Error("a custom animation doesn't read the cache"); } } as any,
    { load: (id: number) => Dat2SeqBase.load(info, id, CustomAnimationRegistry.frameMap(id)!) } as any,
);
/** Where a point at the second bone (0, 100, 0) is at `tick`. */
const handAt = (tick: number): number[] => {
    const seq = loader.load(type.skeletalId)!;
    seq.skeletalBase.updateAnimMatrices(seq, tick);
    return [...vec3.transformMat4(vec3.create(), [0, 100, 0], seq.skeletalBase.bones[1].getFinalMatrix(0) as mat4)].map((value) => Math.round(value) + 0);
};
assert.deepEqual(handAt(0), [0, 100, 0]);
assert.deepEqual(handAt(25), [-100, 0, 0], "a quarter turn");
assert.deepEqual(handAt(50), [0, -100, 0], "half a turn");

CustomAnimationRegistry.register({ kind: "reset" });
const still = Files.animationFiles(skeletalFiles({ angle: 0 }), "still", { getFrameMapData: () => undefined });
CustomAnimationRegistry.register(Files.animationRow(still, 50000, "still", GROUP));
assert.deepEqual(handAt(25), [0, 100, 0], "the second world reuses the group without the quarter turn");
CustomAnimationRegistry.clear();
assert.throws(() => loader.load(type.skeletalId), /doesn't read the cache/, "a reset drops decoded custom sequences");
assert.equal(CustomAnimationRegistry.keyframes(GROUP), undefined);
console.log("custom-skeletal-animations: ok");
