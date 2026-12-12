import { TITLE_SCENERY_NAMESPACE, VISUAL_MODEL_NAMESPACE, type VisualObject } from "../../../../../common/cache/VisualObject";
import type { CacheInfo } from "../../../../../rs/cache/CacheInfo";
import { LocType } from "../../../../../rs/config/loctype/LocType";
import { ByteBuffer } from "../../../../../rs/io/ByteBuffer";
import type { VisualUnderwaterObject } from "../../../../../common/cache/VisualUnderwater";

/** Format selector for the native pre-582 model blocks, not an asserted cache revision. */
const NATIVE_OBJECT_FORMAT: CacheInfo = { name: "HDOS native objects", game: "runescape", revision: 530,
    environment: "local", timestamp: "", size: 0 };

class HdosObjectType extends LocType {
    private newModelBlocks = false;
    override isNewModelsFormat(): boolean { return this.newModelBlocks; }

    override decodeOpcode(opcode: number, buffer: ByteBuffer): void {
        // Fto.H has native meanings for opcodes that modern OSRS repurposed.
        if (opcode === 255) { this.newModelBlocks = true; return; }
        if (opcode === 39) { this.contrast = buffer.readByte() * 5; return; }
        if (opcode === 42) throw new Error("Unsupported native object recolour palette");
        if (opcode === 47 || opcode === 87 || opcode === 91) return;
        if (opcode === 86 || opcode === 101) { buffer.readUnsignedByte(); return; }
        if (opcode === 100) { buffer.readUnsignedByte(); buffer.readUnsignedShort(); return; }
        if (opcode === 102) { buffer.readUnsignedShort(); return; }
        if (opcode === 8) {
            const count = buffer.readUnsignedByte();
            this.types = [];
            this.models = [];
            for (let i = 0; i < count; i++) {
                this.types.push(buffer.readByte());
                const models = buffer.readUnsignedByte();
                this.models.push(Array.from({ length: models }, () => buffer.readInt()));
            }
            return;
        }
        super.decodeOpcode(opcode, buffer);
    }
}

export interface HdosObjectAliases {
    /** Must import or validate the model, then return its separate visual namespace id. */
    aliasModel(nativeId: number): number;
    /** Must import or validate the texture, then return its signed-short-compatible alias. */
    aliasTexture(nativeId: number): number;
    /** Returns an imported default sequence, if the native frames can be translated. */
    aliasSequence?(nativeId: number): number | undefined;
}

export function decodeHdosObject(id: number, data: Int8Array, aliases: HdosObjectAliases, title = false): VisualObject {
    const { native, visual } = decodeObject(id, data, aliases, title ? 5 : 2);
    if (native.seqId >= 0) {
        const sequence = aliases.aliasSequence?.(native.seqId);
        if (sequence !== undefined) visual.visualSequenceId = sequence;
    }
    if (title) {
        const { sizeX, sizeY, clipped, decorDisplacement, seqRandomStart } = native;
        visual.titlePlacement = { sizeX, sizeY, clipped, decorDisplacement, seqRandomStart };
        if (native.transforms) {
            visual.titlePlacement.morph = {
                varbit: native.transformVarbit,
                varp: native.transformVarp,
                locIds: native.transforms.map(id => {
                    if (id === -1) return id;
                    if (!Number.isSafeInteger(id) || id < 0 || id >= TITLE_SCENERY_NAMESPACE) {
                        throw new Error("Invalid native scenery morph target");
                    }
                    return TITLE_SCENERY_NAMESPACE + id;
                }),
            };
        }
        native.post();
        // Shape 22 only sets collision when the definition's clip type is 1.
        if (native.types?.includes(22) && native.clipType !== 1 && native.isInteractive === 0 &&
            native.actions.every(action => !action) && !native.transforms && native.seqId === -1 && !native.randomSeqIds?.length) {
            visual.titlePlacement.staticFloorDecoration = true;
        }
    }
    return visual;
}

export function decodeHdosUnderwaterObject(id: number, data: Int8Array, aliases: HdosObjectAliases): VisualUnderwaterObject {
    const { native, visual } = decodeObject(id, data, aliases, 5);
    return { ...visual, width: native.sizeX, length: native.sizeY, sequenceId: native.seqId };
}

function decodeObject(id: number, data: Int8Array, aliases: HdosObjectAliases, maxGroundContour: number): { native: HdosObjectType; visual: VisualObject } {
    if (!Number.isSafeInteger(id) || id < 0) throw new Error("Invalid visual object id");
    const native = new HdosObjectType(id, NATIVE_OBJECT_FORMAT);
    const buffer = new ByteBuffer(data);
    let terminated = false;
    while (buffer.remaining > 0) {
        const opcode = buffer.readUnsignedByte();
        if (opcode === 0) { terminated = true; break; }
        native.decodeOpcode(opcode, buffer);
        if (buffer.offset > data.length) throw new Error("Truncated native object");
    }
    if (!terminated || buffer.remaining !== 0) throw new Error("Native object has no terminator or has trailing bytes");
    if (native.contourGroundType > maxGroundContour) throw new Error("Unsupported native object ground contour");
    const models = native.models ?? [];
    if (native.types && (native.types.length !== models.length || native.types.some(type => type < 0 || type > 22))) {
        throw new Error("Unsupported native object model shape");
    }
    const modelAlias = (nativeId: number) => {
        if (!Number.isSafeInteger(nativeId) || nativeId < 0) throw new Error("Invalid native object model reference");
        const alias = aliases.aliasModel(nativeId);
        if (!Number.isSafeInteger(alias) || alias < VISUAL_MODEL_NAMESPACE || alias >= VISUAL_MODEL_NAMESPACE * 2) {
            throw new Error("Unresolved native object model reference");
        }
        return alias;
    };
    const textureAlias = (nativeId: number) => {
        const alias = aliases.aliasTexture(nativeId);
        if (!Number.isSafeInteger(alias) || alias < 0 || alias > 32767) throw new Error("Unresolved native object texture reference");
        return alias;
    };
    const visual: VisualObject = {
        id, models: models.map(group => group.map(modelAlias)),
        ...(native.types ? { types: native.types.slice() } : {}),
        recolorFrom: native.recolorFrom?.slice() ?? [], recolorTo: native.recolorTo?.slice() ?? [],
        retextureFrom: native.retextureFrom?.map(textureAlias) ?? [], retextureTo: native.retextureTo?.map(textureAlias) ?? [],
        modelSizeX: native.modelSizeX, modelSizeHeight: native.modelSizeHeight, modelSizeY: native.modelSizeY,
        offsetX: native.offsetX, offsetHeight: native.offsetHeight, offsetY: native.offsetY,
        isRotated: native.isRotated, ambient: native.ambient, contrast: native.contrast, mergeNormals: native.mergeNormals,
        contouredGround: native.contouredGround, contourGroundType: native.contourGroundType, contourGroundParam: native.contourGroundParam,
    };
    return { native, visual };
}
