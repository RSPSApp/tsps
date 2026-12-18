import { Type } from "../Type";

export interface FloorType extends Type {
    hue: number;
    saturation: number;
    lightness: number;

    isOverlay: boolean;
    /** Optional texture for this floor surface, in world model units per repeat. */
    visualTexture?: { id: number; size: number };

    getHueBlend(): number;

    getHueMultiplier(): number;
}
