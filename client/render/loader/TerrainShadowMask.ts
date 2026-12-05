/** Projected scenery coverage. The outer four pixels keep filtering continuous at map seams. */
export interface TerrainShadowMask {
    size: number;
    coverage: Uint8Array;
}

/** Reconstruct the receiver's black alpha from its compact one-bit silhouette. */
export function expandTerrainShadowMask({ size, coverage }: TerrainShadowMask): Uint8Array {
    const count = size * size;
    const result = new Uint8Array(count);
    const covered = (i: number) => (coverage[i >> 3] >> (i & 7)) & 1;
    for (let y = 1; y < size - 1; ++y) {
        let i = y * size + 1;
        const end = (y + 1) * size - 1;
        for (; i < end; ++i) {
            result[i] = 17 * (covered(i) ? 4 : covered(i - 1) + covered(i + 1) + covered(i - size) + covered(i + size));
        }
    }
    return result;
}
