import { FloatUtil } from "../../common/utils/FloatUtil";
import { clamp } from "../../common/utils/MathUtil";
import { DataBuffer } from "../../game/buffer/DataBuffer";

export class VertexBuffer extends DataBuffer {
    static readonly STOCK_STRIDE = 12;
    // The first three words keep vanilla position, UV, shaded colour and priority.
    // Static meshes retain original face HSL/ambient in word4 and native normals in word5.
    static readonly NATIVE_STRIDE = 20;

    // Hashes locate candidates; all packed words must match before reusing a vertex.
    vertexIndices: Map<number, number>;

    constructor(count: number, stride: number = VertexBuffer.STOCK_STRIDE, readonly layout: "world" | "actor" = "world") {
        super(stride, count);
        this.vertexIndices = new Map();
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

        const fraction = (v: number) => Math.floor((v - Math.floor(v)) * 1024);
        const fractions = this.layout === "actor"
            ? fraction(xPos) | (fraction(yPos) << 10) | (fraction(zPos) << 20) : 0;
        const uncompressedDepth = this.layout === "actor" && depthPriority >= 0;
        if (uncompressedDepth && (!Number.isInteger(depthPriority) || depthPriority > 15)) throw new Error("Unsupported projection depth priority");
        // The fractional position uses 30 bits. Keep its precision and use the two
        // free bits for the fourth priority bit and projection-depth mode.
        const extraWord = this.layout === "actor"
            ? fractions | (uncompressedDepth ? 0x80000000 | ((depthPriority & 8) << 27) : 0)
            : nativeNormal;
        const actorNormalWord = this.layout === "actor" ? nativeNormal : 0;
        const actorAmbientWord = this.layout === "actor" ? nativeAmbientFlags : 0;

        const uPacked = clamp(FloatUtil.packFloat11(u), 0, 0x7ff);
        const vPacked = clamp(FloatUtil.packFloat11(v), 0, 0x7ff);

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
            (((textureId >> 9) & 0x1) << 5) |
            (uPacked >> 6);

        if (reuseVertex) {
            let key = Math.imul(v0, 0x85ebca6b) ^ Math.imul(v1, 0xc2b2ae35);
            key = Math.imul(key ^ (key >>> 16) ^ v2, 0x85ebca6b);
            if (this.stride > VertexBuffer.STOCK_STRIDE) {
                key = Math.imul(key ^ actorData, 0xc2b2ae35) ^ extraWord;
            }
            if (this.stride >= 28) key = Math.imul(key ^ actorNormalWord, 0x85ebca6b) ^ actorAmbientWord;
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
                    (this.stride <= VertexBuffer.STOCK_STRIDE || this.view.getInt32(at + 12, true) === (actorData | 0)) &&
                    (this.stride < 20 || this.view.getInt32(at + 16, true) === (extraWord | 0)) &&
                    (this.stride < 28 || (this.view.getInt32(at + 20, true) === (actorNormalWord | 0) &&
                        this.view.getInt32(at + 24, true) === (actorAmbientWord | 0)))) {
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
        if (this.stride > VertexBuffer.STOCK_STRIDE) this.view.setUint32(byteOffset + 12, actorData, true);

        if (this.stride >= 20) this.view.setUint32(byteOffset + 16, extraWord, true);
        if (this.stride >= 28) {
            this.view.setUint32(byteOffset + 20, actorNormalWord, true);
            this.view.setUint32(byteOffset + 24, actorAmbientWord, true);
        }

        return this.offset++;
    }
}
