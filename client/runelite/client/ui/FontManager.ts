import { FontType } from "../config/FontType";
import type { OverlayFont } from "./overlay/OverlayFonts";

/** RuneLite's FontManager: the fonts for `graphics.setFont()`. They are the game's own, from the cache. */
export const FontManager = {
    getRunescapeFont(): OverlayFont {
        return FontType.REGULAR.getFont();
    },

    getRunescapeSmallFont(): OverlayFont {
        return FontType.SMALL.getFont();
    },

    getRunescapeBoldFont(): OverlayFont {
        return FontType.BOLD.getFont();
    },

    /** Java's system font. Overlays here draw only the game's fonts. */
    getDefaultFont(): OverlayFont {
        return FontManager.getRunescapeFont();
    },

    getDefaultBoldFont(): OverlayFont {
        return FontManager.getRunescapeBoldFont();
    },
};
