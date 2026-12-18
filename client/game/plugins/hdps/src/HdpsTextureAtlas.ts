import type { TextureLoader } from "../../../../rs/texture/TextureLoader";
import type { HdpsMaterialColor } from "./HdpsMaterials";

export const HDPS_TEXTURE_SIZE = 128;
export const HDPS_TEXTURE_MIPS = 8;
export const HDPS_TEXTURE_BINDING = 14;
export const HDPS_TEXTURE_SAMPLER_BINDING = 15;

/** FYO.U reduces each 2-by-2 block using the blue channel as its weight. */
function nextMipLevel(source: Int32Array, size: number): Int32Array {
    const half = size >> 1;
    const output = new Int32Array(half * half);
    for (let y = 0; y < half; y++) for (let x = 0; x < half; x++) {
        const offset = (y * size + x) * 2;
        const a = source[offset], b = source[offset + 1], c = source[offset + size], d = source[offset + size + 1];
        const wa = a & 255, wb = b & 255, wc = c & 255, wd = d & 255;
        const weight = wa + wb + wc + wd;
        if (!weight) continue;
        let color = 0;
        for (let shift = 0; shift < 32; shift += 8) {
            const total = ((a >>> shift) & 255) * wa + ((b >>> shift) & 255) * wb +
                ((c >>> shift) & 255) * wc + ((d >>> shift) & 255) * wd;
            color |= Math.floor(total / weight) << shift;
        }
        output[y * half + x] = color;
    }
    return output;
}

/** Ordinary native materials and cutouts share the same trilinear array. */
export function buildHdpsTextureAtlas(rows: readonly HdpsMaterialColor[],
    textureLoader: Pick<TextureLoader, "isSd" | "getPixelsArgb"> | undefined,
    capacity: number, size = HDPS_TEXTURE_SIZE): { layers: ReadonlyMap<number, number>; levels: Uint8Array<ArrayBuffer>[] } {
    const layers = new Map<number, number>();
    const pixels: Int32Array[] = [];
    if (textureLoader) for (const { id } of rows) {
        if (layers.size >= capacity) break;
        if (layers.has(id) || !textureLoader.isSd(id)) continue;
        try {
            const rgba = textureLoader.getPixelsArgb(id, size, true, 1);
            if (rgba.length !== size * size) continue;
            layers.set(id, pixels.length);
            pixels.push(rgba);
        } catch (error) {
            console.warn("HDPS: could not filter native texture", id, error);
        }
    }
    const levels: Uint8Array<ArrayBuffer>[] = [];
    if (pixels.length) for (let width = size; width >= 1; width >>= 1) {
        const level = new Int32Array(width * width * pixels.length);
        for (let layer = 0; layer < pixels.length; layer++) {
            level.set(pixels[layer], layer * width * width);
            if (width > 1) pixels[layer] = nextMipLevel(pixels[layer], width);
        }
        levels.push(new Uint8Array(level.buffer));
    }
    return { layers, levels };
}
