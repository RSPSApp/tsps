import { drawTextGL } from "../../../../widgets/components/TextRenderer";
import type { WidgetOverlayDrawContext } from "../../../../game/plugins/ClientPluginManager";
import type { OverlayFont } from "./OverlayFonts";

/**
 * Text anchored to the scene (a label over a ground item, an NPC's name) rather than placed in
 * a panel. RuneLite draws it on the game canvas, so Stretched Mode and Interface scaling enlarge
 * it with everything else. Here the scene is projected straight to device pixels, so the text and
 * the pixel distances around it take the interface's device scale themselves: the scale widgets,
 * tooltips, overhead text and hitsplats are drawn at.
 *
 * Panels get their scale from `context.place()` and must not use this as well.
 */
export type SceneScale = { x: number; y: number };
export type SceneRect = { x: number; y: number; w: number; h: number };

/** A font's glyph scale on each axis (its own size times the scene scale) and the scene scale alone. */
export type SceneFont = { id: number; scaleX: number; scaleY: number; scene: SceneScale };

export const SCENE_SCALE_ONE: SceneScale = { x: 1, y: 1 };

/** The line height of the cache fonts at 16pt. */
const LINE_HEIGHT = 16;

const positive = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 1);

/** Device pixels per interface pixel for scene-anchored drawing in this draw. */
export function sceneScale(context: Pick<WidgetOverlayDrawContext, "overlayTextScale">): SceneScale {
    const scale = context.overlayTextScale?.();
    const x = positive(scale?.x), y = positive(scale?.y);
    return x === 1 && y === 1 ? SCENE_SCALE_ONE : { x, y };
}

export function sceneFont(font: OverlayFont, scale: SceneScale): SceneFont {
    return { id: font.id, scaleX: font.scale * scale.x, scaleY: font.scale * scale.y, scene: scale };
}

/** The text's width in device pixels (a guess of `fallbackGlyphWidth` per glyph without the font). */
export function sceneTextWidth(
    fontLoader: WidgetOverlayDrawContext["fontLoader"],
    font: SceneFont,
    text: string,
    fallbackGlyphWidth = 7,
): number {
    const bitmap = fontLoader(font.id);
    return (bitmap ? bitmap.measure(text) : text.length * fallbackGlyphWidth) * font.scaleX;
}

export type SceneTextOptions = {
    /** `x` is the text's centre rather than its left edge. */
    center?: boolean;
    alpha?: number;
    /** A black outline instead of the shadow. */
    outline?: boolean;
    /** The text's width, when the caller has measured it already. */
    width?: number;
};

/**
 * Draws one line with its baseline at (x, y), as Graphics.drawString takes it, shadowed.
 * Returns the device rect of the glyph box: from the line's top to its descent.
 */
export function drawSceneText(
    context: Pick<WidgetOverlayDrawContext, "renderer" | "fontLoader">,
    font: SceneFont,
    text: string,
    x: number,
    y: number,
    color: number,
    options: SceneTextOptions = {},
): SceneRect {
    const w = options.width ?? sceneTextWidth(context.fontLoader, font, text);
    const h = LINE_HEIGHT * font.scaleY;
    const left = options.center ? x - w / 2 : x;
    const top = y - h + 3 * font.scaleY;
    const pad = 2 * font.scaleX;
    const alpha = options.alpha ?? 1;
    const draw = (dx: number, dy: number, rgb: number, shadow: boolean) =>
        drawTextGL(context.renderer, context.fontLoader, text, left - pad + dx, top + dy, w + 2 * pad, h, font.id, rgb,
            1, 2, shadow, alpha, undefined, font.scaleX, font.scaleY);
    if (options.outline) {
        // One interface pixel each way whatever the font's size, as RuneLite's outline is.
        const ox = Math.max(1, Math.round(font.scene.x)), oy = Math.max(1, Math.round(font.scene.y));
        draw(0, oy, 0, false);
        draw(0, -oy, 0, false);
        draw(ox, 0, 0, false);
        draw(-ox, 0, 0, false);
        draw(0, 0, color, false);
    } else {
        draw(0, 0, color, true);
    }
    return { x: left, y: y - h, w, h: h + 4 * font.scaleY };
}
