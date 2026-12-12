import { VISUAL_MODEL_NAMESPACE } from "../../../../../common/cache/VisualObject";
import type { VisualKit } from "../../../../../common/cache/VisualKit";
import { ByteBuffer } from "../../../../../rs/io/ByteBuffer";
import type { HdosObjectAliases } from "./HdosObjectFormats";
import type { VisualNpc } from "../../../../../common/cache/VisualNpc";
import type { CacheInfo } from "../../../../../rs/cache/CacheInfo";
import { NpcType } from "../../../../../rs/config/npctype/NpcType";
import type { ModelData } from "../../../../../rs/model/ModelData";

const NPC_MESH_ARRAYS = ["verticesX", "verticesY", "verticesZ", "indices1", "indices2", "indices3", "vertexSkins", "faceSkins"] as const;
type NpcMesh = Pick<ModelData, "verticesCount" | "faceCount" | typeof NPC_MESH_ARRAYS[number] | "animMayaGroups" | "animMayaScales">;

/** Material-only swaps can use the stock NPC's animation and mesh component offsets. */
export function isHdosNpcMaterialReplacement(stock: NpcMesh, replacement: NpcMesh): boolean {
    const equal = (a: Int32Array | undefined, b: Int32Array | undefined): boolean =>
        a === b || (a !== undefined && b !== undefined && a.length === b.length && a.every((value, i) => value === b[i]));
    const equalGroups = (a: Int32Array[] | undefined, b: Int32Array[] | undefined): boolean =>
        a === b || (a !== undefined && b !== undefined && a.length === b.length && a.every((group, i) => equal(group, b[i])));
    return stock.verticesCount === replacement.verticesCount && stock.faceCount === replacement.faceCount &&
        NPC_MESH_ARRAYS.every(key => equal(stock[key], replacement[key])) &&
        equalGroups(stock.animMayaGroups, replacement.animMayaGroups) && equalGroups(stock.animMayaScales, replacement.animMayaScales);
}

/** Native selection metadata is needed to resolve styles absent from the CRC table. */
export function decodeHdosKitDefinition(data: Int8Array): Omit<VisualKit, "id"> & { bodyPartId: number; nonSelectable: boolean } {
    const buffer = new ByteBuffer(data);
    let terminated = false;
    let bodyPartId = -1, nonSelectable = false;
    let models: number[] = [];
    const heads = new Array<number>(5).fill(-1);
    const recolorFrom: number[] = [], recolorTo: number[] = [], retextureFrom: number[] = [], retextureTo: number[] = [];
    while (buffer.remaining > 0) {
        const opcode = buffer.readUnsignedByte();
        if (opcode === 0) { terminated = true; break; }
        if (opcode === 1) bodyPartId = buffer.readUnsignedByte();
        else if (opcode === 2 || opcode === 5) models = Array.from({ length: buffer.readUnsignedByte() }, () =>
            opcode === 2 ? buffer.readUnsignedShort() : buffer.readInt());
        else if (opcode === 3) nonSelectable = true;
        else if (opcode === 40 || opcode === 41) {
            const from = opcode === 40 ? recolorFrom : retextureFrom, to = opcode === 40 ? recolorTo : retextureTo;
            const count = buffer.readUnsignedByte();
            for (let i = 0; i < count; i++) { from.push(buffer.readUnsignedShort()); to.push(buffer.readUnsignedShort()); }
        } else if (opcode >= 60 && opcode < 70) heads[opcode - 60] = buffer.readUnsignedShort();
        else if (opcode >= 70 && opcode < 80) heads[opcode - 70] = buffer.readInt();
        else throw new Error(`Unsupported native kit opcode ${opcode}`);
    }
    if (!terminated || buffer.remaining !== 0) throw new Error("Native kit has no terminator or has trailing bytes");
    return { bodyPartId, nonSelectable, modelIds: models, ifModelIds: heads, recolorFrom, recolorTo, retextureFrom, retextureTo };
}

/** Native config index 2/archive 3. Target gameplay selection metadata stays in the base cache. */
export function decodeHdosKit(id: number, data: Int8Array, aliases: HdosObjectAliases): VisualKit {
    if (!Number.isSafeInteger(id) || id < 0) throw new Error("Invalid visual kit id");
    const definition = decodeHdosKitDefinition(data);
    const model = (native: number) => {
        const resolved = aliases.aliasModel(native);
        if (!Number.isSafeInteger(resolved) || resolved < VISUAL_MODEL_NAMESPACE || resolved >= VISUAL_MODEL_NAMESPACE * 2) {
            throw new Error("Unresolved native kit model reference");
        }
        return resolved;
    };
    const texture = (native: number) => {
        const resolved = aliases.aliasTexture(native);
        if (!Number.isSafeInteger(resolved) || resolved < 0 || resolved > 32767) throw new Error("Unresolved native kit texture reference");
        return resolved;
    };
    return { id, modelIds: definition.modelIds.map(model), ifModelIds: definition.ifModelIds.map(native => native === -1 ? -1 : model(native)),
        recolorFrom: definition.recolorFrom, recolorTo: definition.recolorTo,
        retextureFrom: definition.retextureFrom.map(texture), retextureTo: definition.retextureTo.map(texture) };
}

const NATIVE_NPC_FORMAT: CacheInfo = { name: "HDOS native NPCs", game: "runescape", revision: 530,
    environment: "local", timestamp: "", size: 0 };
const NATIVE_NPC_OPCODES = new Set([1, 2, 8, 12, 13, 14, 15, 16, 17, 30, 31, 32, 33, 34, 40, 41, 42, 53, 60, 61, 62,
    93, 95, 97, 98, 99, 100, 101, 102, 103, 106, 107, 109, 111, 113, 114, 115, 118, 119, 121, 122, 123, 125, 126, 127, 128,
    134, 135, 136, 137, 138, 140, 141, 142, 143, 150, 151, 152, 153, 154, 155, 159, 160, 162, 163, 164, 249]);

/** Fth's native NPC layout has palette recolours and a sound-radius byte modern OSRS differs on. */
class HdosNpcType extends NpcType {
    override decodeOpcode(opcode: number, buffer: ByteBuffer): void {
        if (!NATIVE_NPC_OPCODES.has(opcode)) throw new Error(`Unsupported native NPC opcode ${opcode}`);
        if (opcode === 42) throw new Error("Unsupported native NPC recolour palette");
        if (opcode === 8 || opcode === 53 || opcode === 126) return;
        super.decodeOpcode(opcode, buffer);
        if (opcode === 134) buffer.readUnsignedByte();
    }
}

export function decodeHdosNpcType(id: number, data: Int8Array): NpcType {
    if (!Number.isSafeInteger(id) || id < 0) throw new Error("Invalid visual NPC id");
    const native = new HdosNpcType(id, NATIVE_NPC_FORMAT);
    const buffer = new ByteBuffer(data);
    let terminated = false;
    while (buffer.remaining > 0) {
        const opcode = buffer.readUnsignedByte();
        if (opcode === 0) { terminated = true; break; }
        native.decodeOpcode(opcode, buffer);
        if (buffer.offset > data.length) throw new Error("Truncated native NPC");
    }
    if (!terminated || buffer.remaining !== 0) throw new Error("Native NPC has no terminator or has trailing bytes");
    return native;
}

export function decodeHdosNpc(id: number, data: Int8Array, aliases: HdosObjectAliases): VisualNpc {
    const native = decodeHdosNpcType(id, data);
    const model = (nativeId: number) => {
        if (nativeId < 0 || nativeId === 65535) throw new Error("Unsupported native NPC model reference");
        const alias = aliases.aliasModel(nativeId);
        if (!Number.isSafeInteger(alias) || alias < VISUAL_MODEL_NAMESPACE || alias >= VISUAL_MODEL_NAMESPACE * 2) {
            throw new Error("Unresolved native NPC model reference");
        }
        return alias;
    };
    const texture = (nativeId: number) => {
        const alias = aliases.aliasTexture(nativeId);
        if (!Number.isSafeInteger(alias) || alias < 0 || alias > 32767) throw new Error("Unresolved native NPC texture reference");
        return alias;
    };
    return { id, modelIds: (native.modelIds ?? []).map(model), chatheadModelIds: (native.chatheadModelIds ?? []).map(model),
        ...(native.modelOffsets ? { modelOffsets: native.modelOffsets.map(offset => offset ? [...offset] : null) } : {}),
        recolorFrom: native.recolorFrom?.slice() ?? [], recolorTo: native.recolorTo?.slice() ?? [],
        retextureFrom: native.retextureFrom?.map(texture) ?? [], retextureTo: native.retextureTo?.map(texture) ?? [],
        widthScale: native.widthScale, heightScale: native.heightScale, ambient: native.ambient, contrast: native.contrast };
}
