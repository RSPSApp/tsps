import { FloatUtil } from "../../common/utils/FloatUtil";
import { clamp } from "../../common/utils/MathUtil";
import { DataBuffer } from "../../game/buffer/DataBuffer";
import { HD_VOID_FACE_UV_TAG } from "../../game/plugins/hd/HdVoidMaterial";
import { HD_TZHAAR_FACE_UV_TAG } from "../../game/plugins/hd/HdTzHaarReskin";
import {
    ACTOR_AUTHORED_MATERIAL_OFFSET,
    ACTOR_NATIVE_LAYOUT,
    NATIVE_ACTOR_AUTHORED_MATERIAL_OFFSET,
    NATIVE_ACTOR_VERTEX_STRIDE,
    ACTOR_NATIVE_AMBIENT_FLAGS_OFFSET,
    ACTOR_NATIVE_NORMAL_OFFSET,
    ACTOR_VERTEX_STRIDE,
} from "./ActorNormals";
import { Int32IndexMap } from "../../common/utils/Int32IndexMap";

/** The fractional part of v in 1/1024ths (a module function: a closure per vertex is garbage). */
function fraction(v: number): number {
    return Math.floor((v - Math.floor(v)) * 1024);
}

export class VertexBuffer extends DataBuffer {
    static readonly STRIDE = 12;
    static readonly HD_STRIDE = 16;
    static readonly NATIVE_STRIDE = 20;
    static readonly NATIVE_COLOR_OFFSET = 12;
    static readonly NATIVE_NORMAL_OFFSET = 16;
    static readonly AUTHORED_MATERIAL_OFFSET = 12;
    static readonly AUTHORED_MATERIAL_LOCATION = 7;

    // Hashes locate candidates; all packed words must match before reusing a vertex.
    vertexIndices: Int32IndexMap;

    constructor(count: number, stride: number = VertexBuffer.STRIDE, readonly layout: "world" | "actor" = stride >= ACTOR_VERTEX_STRIDE ? "actor" : "world") {
        super(stride, count);
        this.vertexIndices = new Int32IndexMap();
    }

    // Compress OSRS face priorities (typically 0..11) into 3 bits (0..7)
    // while preserving useful ordering bands. Collapses 4..7 into two bands
    // and 8..11 into the top two bands so overlays remain clearly above base.
    private static compressPriority(p: number): number {
        if (p < 0) return 0;
        if (p <= 3) return p; // 0..3 -> 0..3
        if (p <= 7) return 4 + ((p - 4) >> 1); // 4..5 -> 4, 6..7 -> 5
        return 6 + ((p - 8) >> 1); // 8..9 -> 6, 10..11 -> 7
    }

    addVertex(
        x: number,
        y: number,
        z: number,
        hsl: number,
        alpha: number,
        u: number,
        v: number,
        textureId: number,
        reuseVertex: boolean = true,
        priority: number = 0,
        priorityIsPacked: boolean = false,
        actorData: number = 0,
        modelColor?: number,
        actorFlags: number = 0,
        matchGroundColor: boolean = false,
        voidColor: boolean = false,
        tzHaarColor: boolean = false,
        authoredMaterial: number = 0,
        nativeNormal: number = 0,
        depthPriority: number = -1,
        nativeAmbientFlags: number = 0,
    ) {
        if (textureId >= 1024) {
            textureId = -1;
        }
        const isTextured = textureId !== -1;
        if (isTextured) {
            // textureId = 119;
            // only light
            hsl &= 127;
            hsl |= (textureId & 0x1ff) << 7;
        }

        const xPos = clamp(x + 0x4000, 0, 0x8000);
        const yPos = clamp(-y + 0x4000, 0, 0x8000);
        const zPos = clamp(z + 0x4000, 0, 0x8000);

        const isActor = this.layout === "actor";
        const fractions = isActor
            ? fraction(xPos) | (fraction(yPos) << 10) | (fraction(zPos) << 20) : 0;
        const hasNativeActorLighting = isActor && this.stride === NATIVE_ACTOR_VERTEX_STRIDE;
        const uncompressedDepth = hasNativeActorLighting && depthPriority >= 0;
        if (uncompressedDepth && (!Number.isInteger(depthPriority) || depthPriority > 15)) throw new Error("Unsupported projection depth priority");
        // The fractional position uses 30 bits. Keep its precision and use the two
        // free bits for the fourth priority bit and projection-depth mode.
        const extraWord = isActor
            ? fractions | (hasNativeActorLighting ? (uncompressedDepth ? 0x80000000 | ((depthPriority & 8) << 27) : 0) : actorFlags)
            : nativeNormal;
        const actorNormalWord = nativeNormal;
        const actorAmbientWord = nativeAmbientFlags | actorFlags | ACTOR_NATIVE_LAYOUT;
        const actorMaterialOffset = hasNativeActorLighting ? NATIVE_ACTOR_AUTHORED_MATERIAL_OFFSET : ACTOR_AUTHORED_MATERIAL_OFFSET;
        const hasActorMaterial = isActor && this.stride >= ACTOR_VERTEX_STRIDE;
        const hasExtraWord = this.stride >= VertexBuffer.NATIVE_STRIDE;
        const fourthWord = this.stride === VertexBuffer.HD_STRIDE ? authoredMaterial : actorData;
        const hasFourthWord = this.stride > VertexBuffer.STRIDE;

        // Untextured UV and texture bits carry HD model color metadata.
        const packedModel = !isTextured && modelColor !== undefined;
        const uPacked = packedModel ? (modelColor >>> 9) & 0x7ff : clamp(FloatUtil.packFloat11(u), 0, 0x7ff);
        const vPacked = packedModel
            ? (tzHaarColor ? HD_TZHAAR_FACE_UV_TAG : voidColor ? HD_VOID_FACE_UV_TAG : matchGroundColor ? 0 : 0x600) | (modelColor & 0x1ff)
            : clamp(FloatUtil.packFloat11(v), 0, 0x7ff);

        const v0 = (xPos << 17) | ((uPacked & 0x3f) << 11) | vPacked;

        const v1 = yPos | (hsl << 15) | (Number(isTextured) << 31);

        // Pack per-face priority (0-7, 3 bits) into bits [8:6] (previously unused)
        // Keep uPacked high bits at [4:0] and textureId bit at [5]
        const packedPriority = uncompressedDepth ? depthPriority & 7 : priorityIsPacked
            ? clamp(priority, 0, 7)
            : VertexBuffer.compressPriority(priority);
        const v2 =
            (zPos << 17) |
            (alpha << 9) |
            ((packedPriority & 0x7) << 6) |
            ((packedModel ? (modelColor >>> 20) & 1 : (textureId >> 9) & 1) << 5) |
            (uPacked >> 6);

        if (reuseVertex) {
            let key = Math.imul(v0, 0x85ebca6b) ^ Math.imul(v1, 0xc2b2ae35);
            key = Math.imul(key ^ (key >>> 16) ^ v2, 0x85ebca6b);
            if (hasFourthWord) {
                key = Math.imul(key ^ fourthWord, 0xc2b2ae35) ^ (hasExtraWord ? extraWord : 0);
            }
            if (hasNativeActorLighting) key = Math.imul(key ^ actorNormalWord, 0x85ebca6b) ^ actorAmbientWord;
            if (hasActorMaterial && authoredMaterial) {
                key = Math.imul(key ^ authoredMaterial, 0x85ebca6b);
            }
            key ^= key >>> 16;
            for (;;) {
                const cachedIndex = this.vertexIndices.get(key);
                if (cachedIndex === undefined) {
                    this.vertexIndices.set(key, this.offset);
                    break;
                }
                const at = cachedIndex * this.stride;
                if (this.view.getInt32(at, true) === v0 &&
                    this.view.getInt32(at + 4, true) === v1 &&
                    this.view.getInt32(at + 8, true) === v2 &&
                    (!hasFourthWord || this.view.getInt32(at + 12, true) === (fourthWord | 0)) &&
                    (!hasExtraWord || this.view.getInt32(at + 16, true) === (extraWord | 0)) &&
                    (!hasNativeActorLighting || (this.view.getInt32(at + ACTOR_NATIVE_NORMAL_OFFSET, true) === (actorNormalWord | 0) &&
                        this.view.getInt32(at + ACTOR_NATIVE_AMBIENT_FLAGS_OFFSET, true) === (actorAmbientWord | 0))) &&
                    (!hasActorMaterial || this.view.getInt32(at + actorMaterialOffset, true) === (authoredMaterial | 0))) {
                    return cachedIndex;
                }
                // Probe past hash collisions instead of merging different packed vertices.
                key = (key + 1) | 0;
            }
        }
        this.ensureSize(1);
        const byteOffset = this.byteOffset();

        this.view.setUint32(byteOffset, v0, true);
        this.view.setUint32(byteOffset + 4, v1, true);
        this.view.setUint32(byteOffset + 8, v2, true);
        if (hasFourthWord) this.view.setUint32(byteOffset + 12, fourthWord, true);

        if (hasExtraWord) this.view.setUint32(byteOffset + 16, extraWord, true);
        if (hasNativeActorLighting) {
            this.view.setUint32(byteOffset + ACTOR_NATIVE_NORMAL_OFFSET, actorNormalWord, true);
            this.view.setUint32(byteOffset + ACTOR_NATIVE_AMBIENT_FLAGS_OFFSET, actorAmbientWord, true);
        }
        if (hasActorMaterial) this.view.setUint32(byteOffset + actorMaterialOffset, authoredMaterial, true);

        return this.offset++;
    }
}
