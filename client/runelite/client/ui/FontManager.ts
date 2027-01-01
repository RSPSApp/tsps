import { FontType } from "../config/FontType";
import { resolveFontType, type OverlayFont } from "./overlay/OverlayFonts";

/** RuneLite's FontManager: the fonts for `graphics.setFont()`. They are the game's own, from the cache. */
export const FontManager = {
    getRunescapeFont(): OverlayFont {
        return resolveFontType(FontType.REGULAR);
    },

    getRunescapeSmallFont(): OverlayFont {
        return resolveFontType(FontType.SMALL);
    },

    getRunescapeBoldFont(): OverlayFont {
        return resolveFontType(FontType.BOLD);
    },

    /** Java's system font. Overlays here draw only the game's fonts. */
    getDefaultFont(): OverlayFont {
        return FontManager.getRunescapeFont();
    },

    getDefaultBoldFont(): OverlayFont {
        return FontManager.getRunescapeBoldFont();
    },
};
