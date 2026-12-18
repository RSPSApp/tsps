import { TextureMaterial } from "./TextureMaterial";

export interface TextureLoader {
    getTextureIds(): number[];

    getTextureIndex(id: number): number;

    isSmall(id: number): boolean;

    isSd(id: number): boolean;

    /** Override texture availability for software item rendering. */
    isSoftwareTexture?(id: number): boolean;

    isTransparent(id: number): boolean;
    /** True for binary coverage textures that can write depth after an alpha test. */
    isAlphaMasked?(id: number): boolean;

    // TODO: move to TextureMaterial
    getAverageHsl(id: number): number;

    // TODO: remove
    getAnimationUv(id: number): [number, number];
    // getMoveU(id: number): number;
    // getMoveV(id: number): number;

    getMaterial(id: number): TextureMaterial;

    getFrameCount(id: number): number;

    getPixelsRgb(
        id: number,
        size: number,
        flipH: boolean,
        brightness: number,
        frame?: number,
    ): Int32Array;
    getPixelsArgb(
        id: number,
        size: number,
        flipH: boolean,
        brightness: number,
        frame?: number,
    ): Int32Array;
}
