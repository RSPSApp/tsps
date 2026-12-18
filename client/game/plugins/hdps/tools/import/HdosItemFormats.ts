import { VISUAL_ITEM_MODEL_FIELDS, VISUAL_ITEM_SCALAR_FIELDS, type VisualItem } from "../../../../../common/cache/VisualItem";
import { VISUAL_MODEL_NAMESPACE } from "../../../../../common/cache/VisualObject";
import type { CacheInfo } from "../../../../../rs/cache/CacheInfo";
import { ObjType } from "../../../../../rs/config/objtype/ObjType";
import { ByteBuffer } from "../../../../../rs/io/ByteBuffer";
import type { HdosObjectAliases } from "./HdosObjectFormats";

// Select legacy numeric/string encodings. This is not a claim about the supplied cache revision.
const NATIVE_ITEM_FORMAT: CacheInfo = { name: "HDOS native items", game: "runescape", revision: 530,
    environment: "local", timestamp: "", size: 0 };
const NATIVE_ITEM_OPCODES = new Set([1, 2, 4, 5, 6, 7, 8, 11, 12, 13, 16, 23, 24, 25, 26,
    30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 65, 78, 79,
    90, 91, 92, 93, 95, 96, 97, 98, 100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114, 115,
    121, 122, 125, 126, 127, 128, 129, 130, 132, 249]);

/** FtN uses no legacy Y-offset byte after primary wearable model IDs. */
class HdosItemType extends ObjType {
    override decodeOpcode(opcode: number, buffer: ByteBuffer): void {
        if (!NATIVE_ITEM_OPCODES.has(opcode)) throw new Error(`Unsupported native item opcode ${opcode}`);
        if (opcode === 42) throw new Error("Unsupported native item recolour palette");
        if (opcode === 23 || opcode === 25 || opcode === 45 || opcode === 48) {
            const model = opcode < 44 ? buffer.readUnsignedShort() : buffer.readInt();
            if (opcode === 23 || opcode === 45) this.maleModel = model;
            else this.femaleModel = model;
        } else if (opcode >= 110 && opcode <= 112) {
            this[opcode === 110 ? "resizeX" : opcode === 111 ? "resizeY" : "resizeZ"] = buffer.readUnsignedShort();
        } else super.decodeOpcode(opcode, buffer);
    }
}

/** Native index 19, group id >>> 8, file id & 255; selected by the item definition CRC table. */
export function decodeHdosItem(id: number, data: Int8Array, aliases: HdosObjectAliases): VisualItem {
    if (!Number.isSafeInteger(id) || id < 0) throw new Error("Invalid visual item id");
    const native = new HdosItemType(id, NATIVE_ITEM_FORMAT);
    const buffer = new ByteBuffer(data);
    let terminated = false;
    while (buffer.remaining > 0) {
        const opcode = buffer.readUnsignedByte();
        if (opcode === 0) { terminated = true; break; }
        native.decodeOpcode(opcode, buffer);
    }
    if (!terminated || buffer.remaining !== 0) throw new Error("Native item has no terminator or has trailing bytes");
    const row = { id } as VisualItem;
    for (const field of VISUAL_ITEM_MODEL_FIELDS) {
        const nativeId = native[field]!;
        if (nativeId === -1 && field !== "model") { row[field] = -1; continue; }
        if (!Number.isSafeInteger(nativeId) || nativeId < 0) throw new Error("Unsupported native item model reference");
        const alias = aliases.aliasModel(nativeId);
        if (!Number.isSafeInteger(alias) || alias < VISUAL_MODEL_NAMESPACE || alias >= VISUAL_MODEL_NAMESPACE * 2) {
            throw new Error("Unresolved native item model reference");
        }
        row[field] = alias;
    }
    for (const field of VISUAL_ITEM_SCALAR_FIELDS) row[field] = native[field];
    const texture = (nativeId: number) => {
        const alias = aliases.aliasTexture(nativeId);
        if (!Number.isSafeInteger(alias) || alias < 0 || alias > 32767) throw new Error("Unresolved native item texture reference");
        return alias;
    };
    row.recolorFrom = native.recolorFrom?.slice() ?? []; row.recolorTo = native.recolorTo?.slice() ?? [];
    row.retextureFrom = native.retextureFrom?.map(texture) ?? []; row.retextureTo = native.retextureTo?.map(texture) ?? [];
    return row;
}
