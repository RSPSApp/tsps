import { ByteBuffer } from "../../../../rs/io/ByteBuffer";
import type { VisualEnvironment } from "../../../../common/cache/VisualEnvironment";
import { HDOS_ENVIRONMENT_DEFAULTS } from "./HdpsEnvironmentDefaults";

export interface HdosPointLight {
    flags: number;
    x: number;
    z: number;
    height: number;
    radius: number;
    spans: Int16Array;
    hsl: number;
    effect: number;
    customEffect?: number;
}

/** An mm archive contains the original terrain before the merged tile stream. */
export function readHdosMergedTerrainHeader(bytes: Int8Array) {
    const buffer = new ByteBuffer(bytes);
    const version = buffer.readUnsignedByte();
    if (version !== 1 && version !== 2) throw new Error("Unsupported merged native map version");
    const originalLength = buffer.readInt();
    const originalOffset = buffer.offset;
    skip(buffer, originalLength);
    return { originalOffset, mergedOffset: buffer.offset, wide: version === 2 };
}

function defaults(regionId: number): VisualEnvironment {
    return { ...HDOS_ENVIRONMENT_DEFAULTS, regionId, sun: [...HDOS_ENVIRONMENT_DEFAULTS.sun] };
}

function skip(buffer: ByteBuffer, count: number): void {
    if (count < 0 || count > buffer.remaining) throw new Error("Truncated native map metadata");
    buffer.offset += count;
}

/** FyW(HE,long): the native map's flag-packed environment record. */
export function decodeHdosEnvironment(regionId: number, buffer: ByteBuffer): VisualEnvironment {
    const row = defaults(regionId);
    const flags = buffer.readUnsignedByte();
    if (flags & 1) row.lightColor = buffer.readInt() & 0xffffff;
    if (flags & 2) row.ambient = buffer.readUnsignedShort() / 256;
    if (flags & 4) row.diffuse = buffer.readUnsignedShort() / 256;
    if (flags & 8) row.negativeDiffuse = buffer.readUnsignedShort() / 256;
    if (flags & 16) row.sun = [buffer.readShort(), buffer.readShort(), buffer.readShort()];
    if (flags & 32) row.fogColor = buffer.readInt() & 0xffffff;
    if (flags & 64) {
        const legacyDepth = buffer.readUnsignedShort();
        if (legacyDepth === 65535) {
            row.fogDepthScale = buffer.readFloat();
            row.fogDistance = buffer.readFloat();
        } else row.fogDepthScale = legacyDepth <= 0 ? 1 : Math.min(1, legacyDepth / 1000);
    }
    if (flags & 128) row.environmentMap = Array.from({ length: 6 }, () => buffer.readUnsignedShort());
    if (![row.ambient, row.diffuse, row.negativeDiffuse, row.fogDepthScale, row.fogDistance, ...row.sun].every(Number.isFinite) ||
        row.fogDepthScale < 0 || row.fogDepthScale > 1 || row.fogDistance < 0) throw new Error("Invalid native environment values");
    return row;
}

function skipShadowMap(buffer: ByteBuffer): void {
    // NW.J: four planes, each mode 1 carries a 16x16 shadow-opacity grid.
    for (let plane = 0; plane < 4; plane++) if (buffer.readByte() === 1) skip(buffer, 256);
}

/** NW.p consumes these point-light records between the terrain and environment metadata. */
function skipLight(buffer: ByteBuffer): void {
    skip(buffer, 7); // flags + x/y/height unsigned shorts
    const radius = buffer.readUnsignedByte();
    skip(buffer, (radius * 2 + 1) * 2 + 2); // per-row spans and the palette colour
    const effect = buffer.readUnsignedByte() & 31;
    if (effect === 31) skip(buffer, 2);
}

function decodeLight(buffer: ByteBuffer): HdosPointLight {
    const flags = buffer.readUnsignedByte();
    const x = buffer.readUnsignedShort();
    const z = buffer.readUnsignedShort();
    const height = buffer.readUnsignedShort();
    const radius = buffer.readUnsignedByte();
    const spans = Int16Array.from({ length: radius * 2 + 1 }, () => buffer.readShort());
    const hsl = buffer.readUnsignedShort();
    const effect = buffer.readUnsignedByte();
    const customEffect = (effect & 31) === 31 ? buffer.readUnsignedShort() : undefined;
    return { flags, x, z, height, radius, spans, hsl, effect, customEffect };
}

/** Read a canonical 64x64 native terrain archive, retaining its environment and sky references. */
export function decodeHdosMapEnvironment(regionId: number, bytes: Int8Array): VisualEnvironment | undefined {
    return readMapMetadata(regionId, bytes);
}

export function decodeHdosMapPointLights(regionId: number, bytes: Int8Array): HdosPointLight[] {
    return decodeHdosMapMetadata(regionId, bytes).lights;
}

export function decodeHdosMapMetadata(regionId: number, bytes: Int8Array, merged = false): {
    environment: VisualEnvironment | undefined;
    lights: HdosPointLight[];
} {
    const lights: HdosPointLight[] = [];
    const environment = readMapMetadata(regionId, bytes, lights, merged);
    return { environment, lights };
}

function readMapMetadata(regionId: number, bytes: Int8Array, lights?: HdosPointLight[], merged = false): VisualEnvironment | undefined {
    const buffer = new ByteBuffer(bytes);
    const header = merged ? readHdosMergedTerrainHeader(bytes) : undefined;
    const wide = header?.wide ?? false;
    buffer.offset = header?.mergedOffset ?? 0;
    const overlayValueBytes = (wide ? 2 : 1) + (merged ? 1 : 0);
    // 129 is a valid underlay opcode inside terrain. It denotes a shadow grid only
    // after all four tile planes, where NW.p dispatches to NW.J.
    for (let tile = 0; tile < 4 * 64 * 64; tile++) {
        for (;;) {
            const opcode = wide ? buffer.readUnsignedShort() : buffer.readUnsignedByte();
            if (opcode === 0) break;
            if (opcode === 1) { skip(buffer, 1); break; }
            if (opcode <= 49) skip(buffer, overlayValueBytes);
            else if (merged && opcode > 81) skip(buffer, 1);
        }
    }
    let environment: VisualEnvironment | undefined;
    while (buffer.remaining > 0) {
        const opcode = buffer.readUnsignedByte();
        if (opcode === 0) environment = decodeHdosEnvironment(regionId, buffer);
        else if (opcode === 1) {
            const count = buffer.readUnsignedByte();
            for (let light = 0; light < count; light++) {
                if (lights) lights.push(decodeLight(buffer));
                else skipLight(buffer);
            }
        } else if (opcode === 2) {
            environment ??= defaults(regionId);
            environment.postProcess = [buffer.readUnsignedByte() * 8 / 255,
                buffer.readUnsignedByte() * 8 / 255, buffer.readUnsignedByte() * 8 / 255];
        } else if (opcode === 128) {
            environment ??= defaults(regionId);
            const [id, x, y, z, clip] = Array.from({ length: 5 }, () => buffer.readUnsignedShort());
            environment.skybox = { id: id === 65535 ? -1 : id, x, y, z, clip };
        } else if (opcode === 129) skipShadowMap(buffer);
        else throw new Error(`Unsupported native map metadata ${opcode}`);
        if (buffer.offset > buffer.length) throw new Error("Truncated native map metadata");
    }
    return environment;
}
