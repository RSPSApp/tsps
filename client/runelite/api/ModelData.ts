import type { Model } from "./Model";

/**
 * One of the game's models before it is lit (RuneLite's `net.runelite.api.ModelData`), to change and then `light()`.
 * It is a copy of its own, and so is what `light()` gives, so `cloneVertices()` and `cloneColors()` have nothing left to do; ports can keep calling them.
 */
export interface ModelData {
    cloneVertices(): ModelData;
    cloneColors(): ModelData;
    /** In the axes of `Model`: X east, Y height (negative upwards), Z north. */
    translate(x: number, y: number, z: number): ModelData;
    /** 128 keeps the size. */
    scale(x: number, y: number, z: number): ModelData;
    /** Each face's colour, packed as `JagexColor` does. */
    getFaceColors(): Uint16Array;
    recolor(colorToReplace: number, colorToReplaceWith: number): ModelData;
    /** A model to show, with the game's light on it unless given another. */
    light(ambient?: number, contrast?: number, x?: number, y?: number, z?: number): Model;
}
