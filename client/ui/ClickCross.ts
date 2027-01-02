import type { WidgetOverlay, WidgetOverlayDrawContext } from "../game/plugins/ClientPluginManager";

/**
 * The click cross, as the native client shows it: one cross at a time, fixed on the screen where
 * the mouse was pressed, yellow for a walk (and a helm's heading) and red for an action on
 * something in the scene. It is drawn over the interfaces and under the open menu, so it stays
 * put while the camera turns and is never hidden behind a panel.
 *
 * Four frames of 100 ms each (natively 20 per 20 ms cycle up to 400, frame = cycle / 100).
 *
 * On mobile the cache (script 5965, setfeedbacksprite) asks for a circle instead: 20 frames over
 * the same 400 ms, growing from the press while it fades out. With "Highlight entities on tap" on,
 * its sprite has no action frames, so only a walk shows one.
 */
export type ClickCrossColour = "yellow" | "red";

/** The cross sprites: frames 0-3 yellow, 4-7 red. */
export const CLICK_CROSS_SPRITE = 299;
export const CLICK_CROSS_FRAME_MS = 100;
export const CLICK_CROSS_FRAMES = 4;
/** The sprite is drawn this far up and left of the press, in interface pixels. */
const CROSS_OFFSET = 8;
const CROSS_SIZE = 16;

export const TAP_CIRCLE_FRAME_MS = 20;
export const TAP_CIRCLE_FRAMES = 20;
const CIRCLE_SIZE = 64;

/** What the cache set for a click: the cross, or a circle with that sprite. */
export type ClickFeedback = { sprite: number; circle: boolean };
const CROSS: ClickFeedback = { sprite: CLICK_CROSS_SPRITE, circle: false };

type ActiveCross = { x: number; y: number; colour: ClickCrossColour; start: number; feedback: ClickFeedback };
type ShownCross = { x: number; y: number; frame: number; circle?: { sprite: number; alpha: number } };

let active: ActiveCross | undefined;

const now = (): number => (typeof performance !== "undefined" ? performance.now() : Date.now());

/** Starts a cross at a press position (input coordinates); it replaces the one showing. */
export function showClickCross(x: number, y: number, colour: ClickCrossColour, time: number = now(), feedback: ClickFeedback = CROSS): void {
    active = { x: x | 0, y: y | 0, colour, start: time, feedback };
}

export function clearClickCross(): void {
    active = undefined;
}

/** The cross or circle to draw at `time`: its press position and sprite frame, the red ones last, or nothing. */
export function currentClickCross(time: number = now()): ShownCross | undefined {
    if (!active) return undefined;
    const { x, y, colour, start, feedback: { circle, sprite } } = active;
    const frames = circle ? TAP_CIRCLE_FRAMES : CLICK_CROSS_FRAMES;
    const step = Math.floor((time - start) / (circle ? TAP_CIRCLE_FRAME_MS : CLICK_CROSS_FRAME_MS));
    if (step < 0 || step >= frames) {
        active = undefined;
        return undefined;
    }
    const shown = { x, y, frame: step + (colour === "red" ? frames : 0) };
    return circle ? { ...shown, circle: { sprite, alpha: 1 - step / frames } } : shown;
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

/** A circle is centred on the press. */
function shownRect(cross: ShownCross, width?: number, height?: number): { x: number; y: number; w: number; h: number } {
    const { input, ui } = lastScales;
    if (!cross.circle) return clickCrossRect(cross, input, ui, width, height);
    const w = Math.round((width ?? CIRCLE_SIZE) * ui.x), h = Math.round((height ?? CIRCLE_SIZE) * ui.y);
    return { x: Math.round(cross.x * input.x - w / 2), y: Math.round(cross.y * input.y - h / 2), w, h };
}

const ONE: Scale = { x: 1, y: 1 };
let lastScales: { input: Scale; ui: Scale } = { input: ONE, ui: ONE };

function draw(context: WidgetOverlayDrawContext): { x: number; y: number; w: number; h: number }[] {
    lastScales = { input: context.inputScale?.() ?? ONE, ui: context.overlayTextScale?.() ?? ONE };
    const cross = currentClickCross();
    if (!cross) return [];
    const textures = (context.renderer.canvas as any)?.__textureCache;
    const sprite = textures?.getSpriteByArchiveFrame?.(cross.circle?.sprite ?? CLICK_CROSS_SPRITE, cross.frame);
    if (!sprite?.w || !sprite.h) return [];
    const rect = shownRect(cross, sprite.w, sprite.h);
    if (cross.circle) context.renderer.drawTexture(sprite, rect.x, rect.y, rect.w, rect.h, 1, 1, 0, undefined, false, false, cross.circle.alpha);
    else context.renderer.drawTexture(sprite, rect.x, rect.y, rect.w, rect.h);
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
        return cross ? [shownRect(cross)] : [];
    },
    draw,
};
