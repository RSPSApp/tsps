import { FloatUtil } from "../../common/utils/FloatUtil";
import { clamp } from "../../common/utils/MathUtil";
import { DataBuffer } from "../../game/buffer/DataBuffer";
import { HD_VOID_FACE_UV_TAG } from "../../game/plugins/hd/HdVoidMaterial";
import { HD_TZHAAR_FACE_UV_TAG } from "../../game/plugins/hd/HdTzHaarReskin";
import { ACTOR_AUTHORED_MATERIAL_OFFSET, ACTOR_VERTEX_STRIDE } from "./ActorNormals";
import { Int32IndexMap } from "../../common/utils/Int32IndexMap";

/** The fractional part of v in 1/1024ths (a module function: a closure per vertex is garbage). */
function fraction(v: number): number {
    return Math.floor((v - Math.floor(v)) * 1024);
}

export class VertexBuffer extends DataBuffer {
    static readonly STRIDE = 12;
    static readonly HD_STRIDE = 16;

    // Hashes locate candidates; all packed words must match before reusing a vertex.
    vertexIndices: Int32IndexMap;

    constructor(count: number, stride: number = VertexBuffer.STRIDE) {
        super(stride, count);
        this.vertexIndices = new Int32IndexMap();
    }

    // Compress OSRS face priorities (typically 0..11) into 3 bits (0..7)
    // while preserving useful ordering bands. Collapses 4..7 into two bands
    // and 8..11 into the top two bands so overlays remain clearly above base.
    static compressPriority(p: number): number {
        if (p < 0) return 0;
        if (p <= 3) return p; // 0..3 -> 0..3
        if (p <= 7) return 4 + ((p - 4) >> 1); // 4..5 -> 4, 6..7 -> 5
        return 6 + ((p - 8) >> 1); // 8..9 -> 6, 10..11 -> 7
    }

    private static readonly packedPriorityTables = new WeakMap<ArrayLike<number>, Uint8Array>();

    /**
     * The 3-bit band of each face priority one model uses, indexed by priority (0..255). The OSRS
     * client paints a model's higher priorities over its lower ones, so two priorities the model
     * uses must not share a band: compressPriority alone puts 4 and 5 together, and the Alchemical
     * Hydra lair's floor tiles (star at 5 over the tile at 4, both flat at the same height)
     * z-fought (#8881). Each priority keeps its compressPriority band where it can, moves up past
     * the one below it, and leaves room for the ones above; with more than 8 distinct priorities
     * the bands stay compressPriority's.
     */
    static packedPriorities(priorities: ArrayLike<number>): Uint8Array {
        let table = VertexBuffer.packedPriorityTables.get(priorities);
        if (table) return table;
        const used = new Uint8Array(256);
        for (let i = 0; i < priorities.length; i++) used[priorities[i] & 0xff] = 1;
        let distinct = 0;
        for (let p = 0; p < 256; p++) distinct += used[p];
        table = new Uint8Array(256);
        let previous = -1;
        let rank = 0;
        for (let p = 0; p < 256; p++) {
            const band = VertexBuffer.compressPriority(p);
            if (!used[p] || distinct > 8) {
                table[p] = band;
                continue;
            }
            previous = Math.min(Math.max(band, previous + 1), 7 - (distinct - 1 - rank));
            table[p] = previous;
            rank++;
        }
        VertexBuffer.packedPriorityTables.set(priorities, table);
        return table;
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

        const hasExtra = this.stride >= VertexBuffer.HD_STRIDE;
        const extra = this.stride === VertexBuffer.HD_STRIDE ? authoredMaterial : actorData;
        const fractions = this.stride >= 20
            ? fraction(xPos) | (fraction(yPos) << 10) | (fraction(zPos) << 20) | actorFlags : 0;
        const hasActorMaterial = this.stride >= ACTOR_VERTEX_STRIDE;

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
        const packedPriority = priorityIsPacked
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
            if (hasExtra && (extra || fractions)) {
                key = Math.imul(key ^ extra, 0xc2b2ae35) ^ fractions;
            }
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
                    (!hasExtra || this.view.getInt32(at + 12, true) === (extra | 0)) &&
                    (this.stride < 20 || this.view.getInt32(at + 16, true) === fractions) &&
                    (!hasActorMaterial || this.view.getInt32(at + ACTOR_AUTHORED_MATERIAL_OFFSET, true) === (authoredMaterial | 0))) {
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
        if (hasExtra) this.view.setUint32(byteOffset + 12, extra, true);

        if (this.stride >= 20) this.view.setUint32(byteOffset + 16, fractions, true);
        if (hasActorMaterial) this.view.setUint32(byteOffset + ACTOR_AUTHORED_MATERIAL_OFFSET, authoredMaterial, true);

        return this.offset++;
    }
}
