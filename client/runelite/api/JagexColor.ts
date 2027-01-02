import { rgbToHsl } from "../../render/gfx/clientGraphics";

/** RuneLite's JagexColor: the packed colours of the game's models. */
export const JagexColor = {
    /** The model colour nearest to a 24-bit colour. `brightness` is the game's setting, 1 for none. */
    rgbToHSL(rgb: number, brightness: number): number {
        return rgbToHsl(rgb, brightness);
    },
};
