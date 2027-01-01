import { Color } from "@runelite/awt/Color";
import { FONT_BOLD_12 } from "../../../../ui/fonts";
import type { ConfigManager } from "../../config/ConfigManager";
import type { FontType } from "../../config/FontType";
import { RuneLiteConfig } from "../../config/RuneLiteConfig";

/**
 * The fonts RuneLite's OverlayRenderer hands each overlay by its position: DYNAMIC and DETACHED
 * overlays get the dynamic overlay font, TOOLTIP the tooltip font and the rest the interface
 * font; InfoBoxOverlay sets the infobox font itself.
 */
export type OverlayFontSlot = "dynamic" | "tooltip" | "interface" | "infobox";

/** A slot's font as the overlays draw it: a cache font and a scale on top of their own. */
export type OverlayFont = { id: number; scale: number };

const DEFAULTS: Record<OverlayFontSlot, FontType> = {
    dynamic: RuneLiteConfig.items.dynamicOverlayFont.default as FontType,
    tooltip: RuneLiteConfig.items.tooltipFont.default as FontType,
    interface: RuneLiteConfig.items.interfaceFont.default as FontType,
    infobox: RuneLiteConfig.items.infoboxFont.default as FontType,
};

/** RuneLiteConfig's key for each slot. */
const KEYS: Record<OverlayFontSlot, string> = {
    dynamic: "fontType",
    tooltip: "tooltipFontType",
    interface: "interfaceFontType",
    infobox: "infoboxFontType",
};

/** `type.getFont()`, for the published plugins that call it by this name. */
export const resolveFontType = (type: FontType): OverlayFont => type.getFont();

let fonts: Record<OverlayFontSlot, OverlayFont> = {
    dynamic: DEFAULTS.dynamic.getFont(),
    tooltip: DEFAULTS.tooltip.getFont(),
    interface: DEFAULTS.interface.getFont(),
    infobox: DEFAULTS.infobox.getFont(),
};
let background = Color.fromArgb(RuneLiteConfig.items.overlayBackgroundColor.default as number);
let version = 0;

/** The font's bold face at the same scale, for text RuneLite draws bold whatever the font. */
export function boldFont(font: OverlayFont): OverlayFont {
    return { id: FONT_BOLD_12, scale: font.scale };
}

/** The slot's current font (its default until `bindOverlayFonts` runs). */
export function overlayFont(slot: OverlayFontSlot): OverlayFont {
    return fonts[slot];
}

/** The player's background colour for panels, tooltips and info boxes (RuneLite's "Overlay color"). */
export function overlayBackgroundColor(): Color {
    return background;
}

/** Changes whenever any slot's font or the background colour does, so every overlay redraws (OverlayRenderer's font cache). */
export function overlayFontsVersion(): number {
    return version;
}

/** Reads the slots from RuneLiteConfig now and on every change; returns the unbind. */
export function bindOverlayFonts(configManager: ConfigManager): () => void {
    const config = configManager.getConfig(RuneLiteConfig);
    const load = () => {
        fonts = {
            dynamic: (config.dynamicOverlayFont() as FontType).getFont(),
            tooltip: (config.tooltipFont() as FontType).getFont(),
            interface: (config.interfaceFont() as FontType).getFont(),
            infobox: (config.infoboxFont() as FontType).getFont(),
        };
        background = Color.fromArgb(config.overlayBackgroundColor() as number);
        version++;
    };
    load();
    const keys = new Set([...Object.values(KEYS), "overlayBackgroundColor"]);
    return configManager.addListener((event) => {
        if (event.getGroup() === RuneLiteConfig.group && keys.has(event.getKey())) load();
    });
}
