import type { WidgetOverlay, WidgetOverlayDrawContext } from "../game/plugins/ClientPluginManager";

/**
 * The click cross, as the native client shows it: one cross at a time, fixed on the screen where
 * the mouse was pressed, yellow for a walk (and a helm's heading) and red for an action on
 * something in the scene. It is drawn over the interfaces and under the open menu, so it stays
 * put while the camera turns and is never hidden behind a panel.
 *
 * Four frames of 100 ms each (natively 20 per 20 ms cycle up to 400, frame = cycle / 100).
 */
export type ClickCrossColour = "yellow" | "red";

/** The cross sprites: frames 0-3 yellow, 4-7 red. */
export const CLICK_CROSS_SPRITE = 299;
export const CLICK_CROSS_FRAME_MS = 100;
export const CLICK_CROSS_FRAMES = 4;
/** The sprite is drawn this far up and left of the press, in interface pixels. */
const CROSS_OFFSET = 8;
const CROSS_SIZE = 16;

type ActiveCross = { x: number; y: number; colour: ClickCrossColour; start: number };

let active: ActiveCross | undefined;

const now = (): number => (typeof performance !== "undefined" ? performance.now() : Date.now());

/** Starts a cross at a press position (input coordinates); it replaces the one showing. */
export function showClickCross(x: number, y: number, colour: ClickCrossColour, time: number = now()): void {
    active = { x: x | 0, y: y | 0, colour, start: time };
}

export function clearClickCross(): void {
    active = undefined;
}

/** The cross to draw at `time`: its press position and sprite frame (0-7), or nothing. */
export function currentClickCross(time: number = now()): { x: number; y: number; frame: number } | undefined {
    if (!active) return undefined;
    const step = Math.floor((time - active.start) / CLICK_CROSS_FRAME_MS);
    if (step < 0 || step >= CLICK_CROSS_FRAMES) {
        active = undefined;
        return undefined;
    }
    return { x: active.x, y: active.y, frame: step + (active.colour === "red" ? CLICK_CROSS_FRAMES : 0) };
}

type Scale = { x: number; y: number };

/** Where the cross is drawn on the UI canvas, in device pixels. */
export function clickCrossRect(
    cross: { x: number; y: number },
    inputScale: Scale,
    uiScale: Scale,
    spriteWidth = CROSS_SIZE,
    spriteHeight = CROSS_SIZE,
): { x: number; y: number; w: number; h: number } {
    return {
        x: Math.round(cross.x * inputScale.x) - Math.round(CROSS_OFFSET * uiScale.x),
        y: Math.round(cross.y * inputScale.y) - Math.round(CROSS_OFFSET * uiScale.y),
        w: Math.round(spriteWidth * uiScale.x),
        h: Math.round(spriteHeight * uiScale.y),
    };
}

const ONE: Scale = { x: 1, y: 1 };
let lastScales: { input: Scale; ui: Scale } = { input: ONE, ui: ONE };

function draw(context: WidgetOverlayDrawContext): { x: number; y: number; w: number; h: number }[] {
    lastScales = { input: context.inputScale?.() ?? ONE, ui: context.overlayTextScale?.() ?? ONE };
    const cross = currentClickCross();
    if (!cross) return [];
    const textures = (context.renderer.canvas as any)?.__textureCache;
    const sprite = textures?.getSpriteByArchiveFrame?.(CLICK_CROSS_SPRITE, cross.frame);
    if (!sprite) return [];
    const rect = clickCrossRect(cross, lastScales.input, lastScales.ui, sprite.w, sprite.h);
    context.renderer.drawTexture(sprite, rect.x, rect.y, rect.w, rect.h);
    return [rect];
}

/** Drawn by the UI pass after the interfaces and before the menu, on either renderer. */
export const clickCrossOverlay: WidgetOverlay = {
    drawBeforeMenu: true,
    signature: () => {
        const cross = currentClickCross();
        return cross ? `${cross.x}:${cross.y}:${cross.frame}` : "";
    },
    coverage: () => {
        const cross = currentClickCross();
        return cross ? [clickCrossRect(cross, lastScales.input, lastScales.ui)] : [];
    },
    draw,
};
