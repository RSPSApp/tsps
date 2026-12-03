import type { VisualBase, VisualFloor, VisualFrame, VisualSequence, VisualTexture } from "../../../../../common/cache/VisualAssetBundle";
import { ByteBuffer } from "../../../../../rs/io/ByteBuffer";
import { SeqType } from "../../../../../rs/config/seqtype/SeqType";
import { SeqBase } from "../../../../../rs/model/seq/SeqBase";
import { Dat2SeqFrame } from "../../../../../rs/model/seq/SeqFrame";
import type { CacheIndex } from "../../../../../rs/cache/CacheIndex";
import type { CacheInfo } from "../../../../../rs/cache/CacheInfo";
import { UnderlayFloorType } from "../../../../../rs/config/floortype/UnderlayFloorType";
import { OverlayFloorType } from "../../../../../rs/config/floortype/OverlayFloorType";
import { decodeHdosFloorDefinition } from "../../src/HdosFloorFormat";

/** These are format selectors, not an asserted RuneScape build number. */
const COMMON_OPCODES: CacheInfo = { name: "HDOS native", game: "oldschool", revision: 225, environment: "local", timestamp: "", size: 0 };
export interface Mapping { id: number; crc: number; target: number }
export interface CompactModelMapping { id: number; target: number; native: boolean }

/** Both native floor tables use the existing RS2 floor opcodes, with strict byte consumption. */
export function decodeHdosFloor(id: number, data: Int8Array, overlay: boolean, aliasTexture: (id: number) => number): VisualFloor {
    const type = overlay ? new OverlayFloorType(id, COMMON_OPCODES) : new UnderlayFloorType(id, COMMON_OPCODES);
    decodeHdosFloorDefinition(type, data);
    const row: VisualFloor = { id, rgb: type instanceof UnderlayFloorType ? type.rgbColor : type.primaryRgb,
        textureId: type.textureId < 0 ? -1 : aliasTexture(type.textureId), textureSize: type.textureSize };
    if (type instanceof OverlayFloorType) {
        row.secondaryRgb = type.secondaryRgb;
        row.textureBrightness = type.textureBrightness;
        row.blendTexture = type.blendTexture;
        row.hideUnderlay = type.hideUnderlay;
        row.underwaterColor = type.underwaterColor;
        row.waterOpacity = type.waterOpacity;
    }
    return row;
}

/** Regional paint can reference any floor in either native config archive. */
export function collectHdosFloorTextures(
    configs: Pick<CacheIndex, "getFile" | "getFileIds">,
    aliasTexture: (id: number) => number,
    onFailure: (error: unknown) => void,
): Set<number> {
    const textures = new Set<number>();
    for (const [archive, overlay] of [[1, false], [4, true]] as const) {
        for (const id of configs.getFileIds(archive) ?? []) {
            try {
                const data = configs.getFile(archive, id)?.data;
                if (!data) throw new Error(`Missing native floor definition ${archive}/${id}`);
                const floor = decodeHdosFloor(id, data, overlay, aliasTexture);
                if (floor.textureId >= 0) textures.add(floor.textureId);
            } catch (error) {
                onFailure(error);
            }
        }
    }
    return textures;
}

/** Only interface chrome, tabs and minimap orbs. These names come from HDOS's sprite map. */
export function uiSpriteMappings(properties: string): Array<{ name: string; id: number }> {
    const result: Array<{ name: string; id: number }> = [];
    const ids = new Set<number>();
    for (const line of properties.split(/\r?\n/)) {
        const match = /^([a-z0-9_/-]+)=(\d+)\s*$/.exec(line.trim());
        if (!match || !/^(?:fixed_mode\/|resizeable_mode\/|chatbox\/|tab\/|other\/minimap_orb_)/.test(match[1])) continue;
        const id = Number(match[2]);
        if (!Number.isSafeInteger(id) || id < 0 || ids.has(id) || match[1].includes("..")) continue;
        ids.add(id);
        result.push({ name: match[1], id });
    }
    return result;
}

export function parseMapping(data: Uint8Array): Mapping[] {
    if (data.length < 4) throw new Error("Truncated mapping table");
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const count = view.getInt32(0);
    if (count < 0 || count > 1000000 || data.length !== 4 + count * 12) throw new Error("Invalid mapping table length");
    const rows: Mapping[] = [];
    const seen = new Set<number>();
    for (let i = 0; i < count; i++) {
        const offset = 4 + i * 12;
        const row = { id: view.getInt32(offset), crc: view.getInt32(offset + 4), target: view.getInt32(offset + 8) };
        if (row.id < 0 || row.target < 0 || seen.has(row.id)) throw new Error("Invalid or duplicate mapping id");
        seen.add(row.id);
        rows.push(row);
    }
    return rows;
}

/** F3S.f reads the cmodel table as unsigned shorts. Flag 1 uses the native mesh namespace. */
export function parseCompactModelMapping(data: Int8Array | Uint8Array): CompactModelMapping[] {
    if (data.length < 2) throw new Error("Truncated compact model mapping");
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const count = view.getUint16(0);
    if (data.length !== 2 + count * 6) throw new Error("Invalid compact model mapping length");
    const rows: CompactModelMapping[] = [];
    const seen = new Set<number>();
    for (let i = 0; i < count; i++) {
        const offset = 2 + i * 6;
        const id = view.getUint16(offset), target = view.getUint16(offset + 2), flag = view.getUint16(offset + 4);
        if (flag > 2) throw new Error(`Unknown compact model flag ${flag}`);
        const native = flag === 1;
        const key = id + (native ? 65536 : 0);
        if (seen.has(key)) throw new Error(`Duplicate compact model id ${id}`);
        seen.add(key);
        rows.push({ id, target, native });
    }
    return rows;
}

/** Ft3's HD flags and sound records differ from modern OSRS opcodes 13 onward. */
class HdosSequenceType extends SeqType {
    override decodeOpcode(opcode: number, buffer: ByteBuffer): void {
        if ([14, 15, 16, 18].includes(opcode)) return;
        if (opcode === 13) {
            const frames = buffer.readUnsignedShort();
            for (let i = 0; i < frames; i++) {
                const sounds = buffer.readUnsignedByte();
                if (sounds > 0) {
                    buffer.readUnsignedMedium();
                    for (let j = 1; j < sounds; j++) buffer.readUnsignedShort();
                }
            }
            return;
        }
        if (opcode === 19) { buffer.readUnsignedByte(); buffer.readUnsignedByte(); return; }
        if (opcode === 20) { buffer.readUnsignedByte(); buffer.readUnsignedShort(); buffer.readUnsignedShort(); return; }
        if (opcode < 1 || opcode > 12) throw new Error(`Unsupported HD sequence opcode ${opcode}`);
        super.decodeOpcode(opcode, buffer);
    }
}

export function decodeHdosSequence(id: number, data: Int8Array): VisualSequence {
    const buffer = new ByteBuffer(data);
    const sequence = new HdosSequenceType(id, COMMON_OPCODES);
    let terminated = false;
    while (buffer.remaining > 0) {
        const opcode = buffer.readUnsignedByte();
        if (opcode === 0) { terminated = true; break; }
        sequence.decodeOpcode(opcode, buffer);
        if (buffer.offset > data.length) throw new Error("Truncated HD sequence");
    }
    if (!terminated || buffer.remaining !== 0) throw new Error("HD sequence has no terminator or has trailing bytes");
    sequence.post();
    if (!sequence.frameIds?.length || sequence.frameIds.some(id => id < 0 || id === 65535 || id > 0x1fffffff) || sequence.frameIds.length !== sequence.frameLengths?.length ||
        sequence.frameLengths.some(length => !Number.isInteger(length) || length < 1 || length > 65535)) {
        throw new Error("HD sequence has no supported keyframes");
    }
    return {
        id, frameIds: [...sequence.frameIds], frameLengths: [...sequence.frameLengths], frameStep: sequence.frameStep,
        ...(sequence.masks ? { masks: [...sequence.masks] } : {}),
        ...(sequence.chatFrameIds ? { chatFrameIds: sequence.chatFrameIds.map(id => id === -1 ? 65535 : id) } : {}),
    };
}

/** Lx's HD skeleton has actor flags and uint16 masks, independent of frame header form. */
export function decodeHdosBase(id: number, data: Int8Array): VisualBase {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    let offset = 0;
    const byte = () => {
        if (offset >= data.length) throw new Error("Truncated HD skeleton");
        return view.getUint8(offset++);
    };
    const word = () => byte() * 256 + byte();
    const count = byte();
    const types = Array.from({ length: count }, byte);
    if (types.some(type => ![0, 1, 2, 3, 5].includes(type))) throw new Error("HD skeleton uses unsupported transform types");
    const transformActor = Array.from({ length: count }, () => {
        const flag = byte();
        if (flag !== 0 && flag !== 1) throw new Error("Invalid HD skeleton actor flag");
        return flag === 1;
    });
    const masks = Array.from({ length: count }, word);
    const counts = Array.from({ length: count }, byte);
    const labels = counts.map(size => Array.from({ length: size }, byte));
    if (offset !== data.length) throw new Error("HD skeleton has unsupported extra data");
    return { id, types, transformActor, masks, labels };
}

/** Ordinary native frames use the OSRS header and 8-bit rotations. Extended frames fail closed. */
export function decodeHdosFrame(id: number, data: Int8Array, base: VisualBase): VisualFrame {
    if (data.length < 3) throw new Error("Truncated HD frame");
    const baseId = (data[0] & 255) * 256 + (data[1] & 255);
    const count = data[2] & 255;
    if (baseId !== base.id || count > base.types.length || data.length < 3 + count || (count === 0 && data.length !== 3)) throw new Error("Unsupported HD frame header");
    const native = new SeqBase(base.id, base.types.length, base.types, base.transformActor, Uint16Array.from(base.masks), base.labels);
    const frame = Dat2SeqFrame.load(COMMON_OPCODES, { load: requested => requested === base.id ? native : undefined, clearCache() {} }, data);
    if (frame.transformCount > base.types.length || frame.transformGroups.some(group => group >= base.types.length)) throw new Error("Invalid HD frame transforms");
    return { id, baseId, groups: frame.transformGroups, x: frame.transformX, y: frame.transformY, z: frame.transformZ,
        reset: frame.resetOriginGroups, alpha: frame.hasAlphaTransform, color: frame.hasColorTransform };
}

/** WI.j's material record and MN.f's pre-rasterized, big-endian ARGB mip level. */
export function decodeHdosTexture(id: number, metadata: Int8Array, pixels: Int8Array, size = 128): VisualTexture {
    if (metadata.length !== 22 || pixels.length !== size * size * 4) throw new Error("Unsupported HD texture layout");
    const material = new DataView(metadata.buffer, metadata.byteOffset, metadata.byteLength);
    const nativeEffect = material.getUint8(6);
    // MN.w normalizes native 7 to specular; FA.b sends plain effect 0 for the native 8 fallback.
    const effect = nativeEffect === 7 ? 1 : nativeEffect === 8 ? 0 : nativeEffect;
    if (effect !== 0 && effect !== 1 && effect !== 2 && effect !== 4 && effect !== 5 && effect !== 6) throw new Error("HD texture requires an unported material shader");
    const animU = material.getFloat32(13), animV = material.getFloat32(17);
    // UM.k uploads 50 shader-time units per second. OSRS's existing animation path
    // uses the same (seconds / 0.02) * speed / 128 equation as native main.frag.
    // The browser material atlas stores signed bytes, so only exact speeds fit.
    if ([animU, animV].some(speed => !Number.isInteger(speed) || speed < -128 || speed > 127)) {
        throw new Error("HD texture requires unsupported UV scrolling precision or range");
    }
    const source = new DataView(pixels.buffer, pixels.byteOffset, pixels.byteLength);
    const bytes = new Uint8Array(pixels.length);
    const output = new DataView(bytes.buffer);
    let transparent = effect === 4 || effect === 5;
    let fractionalAlpha = false;
    for (let offset = 0; offset < pixels.length; offset += 4) {
        const argb = source.getUint32(offset);
        const alpha = argb >>> 24;
        // Native effect 1 uses this channel as a reflection mask and restores face alpha.
        // Keep its bytes intact for shading, but never classify it as transparent geometry.
        transparent ||= effect !== 1 && alpha < 255;
        fractionalAlpha ||= effect !== 1 && alpha > 0 && alpha < 255;
        output.setUint32(offset, argb, true);
    }
    return { id, size, pixels: Buffer.from(bytes).toString("base64"), averageHsl: material.getUint16(8), transparent,
        // WI.W selects which materials survive the native software item model conversion.
        softwareTexture: material.getUint8(0) === 1,
        color: { grayBlend: material.getUint8(5) / 256, brightness: 1 + material.getUint8(4) / 256,
            ...(effect ? { effect, effectArgument: material.getUint8(7) } : {}),
            ...(material.getUint8(11) !== 1 ? { clampU: true } : {}), ...(material.getUint8(12) !== 1 ? { clampV: true } : {}) },
        material: { animU, animV, alphaCutOff: transparent && !fractionalAlpha && effect !== 2 && effect !== 4 && effect !== 5 ? 0.5 : 0,
            frameCount: 1, animSpeed: Math.max(Math.abs(animU), Math.abs(animV)) } };
}
