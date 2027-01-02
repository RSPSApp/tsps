import type { WidgetOverlay, WidgetOverlayDrawContext } from "../game/plugins/ClientPluginManager";
import { drawTextGL } from "../widgets/components/TextRenderer";
import { FONT_BOLD_12 } from "./fonts";

/**
 * What a tap on the live mobile client does, in a box beside it ("Talk-to Arthur"). Times, colours and
 * size are measured in a recording of it: whole for 400 ms, then fading to half by 800 ms, and gone.
 * Ours: how far from the finger it is, as a recording doesn't show where that was.
 */
const WHOLE_MS = 400;
const SHOWN_MS = 800;
const FADE_STEP_MS = 20;
const OFFSET_X = 28;
const PADDING = 4;
const HEIGHT = 25;
const TEXT_Y = 3;
const TEXT_HEIGHT = 16;
/** Wider than any letter of the font: what may change is known before the text is measured. */
const MAX_LETTER = 12;
const FILL = [0x5d / 255, 0x54 / 255, 0x47 / 255] as const;

let active: { x: number; y: number; text: string; start: number } | undefined;
let last = { input: { x: 1, y: 1 }, ui: { x: 1, y: 1 }, width: 0, height: 0 };

const now = (): number => (typeof performance !== "undefined" ? performance.now() : Date.now());
const plain = (text: string) => text.replace(/<[^>]*>/g, "");

/** Shows a label for a tap at this position (input coordinates); it replaces the one showing. */
export function showTapLabel(x: number, y: number, text: string, time: number = now()): void {
    active = { x, y, text, start: time };
}

export function clearTapLabel(): void {
    active = undefined;
}

export function currentTapLabel(time: number = now()): { x: number; y: number; text: string; alpha: number } | undefined {
    if (!active) return undefined;
    const age = time - active.start;
    if (age < 0 || age >= SHOWN_MS) {
        active = undefined;
        return undefined;
    }
    const faded = Math.max(0, Math.floor((age - WHOLE_MS) / FADE_STEP_MS) * FADE_STEP_MS);
    return { x: active.x, y: active.y, text: active.text, alpha: 1 - faded / SHOWN_MS };
}

/** Right of the tap, and kept on the screen. */
function rectOf(label: { x: number; y: number }, textWidth: number): { x: number; y: number; w: number; h: number } {
    const { input, ui, width, height } = last;
    const w = Math.round((textWidth + PADDING * 2) * ui.x), h = Math.round(HEIGHT * ui.y);
    return {
        x: Math.max(0, Math.min(Math.round(label.x * input.x + OFFSET_X * ui.x), width - w)),
        y: Math.max(0, Math.min(Math.round(label.y * input.y), height - h)),
        w,
        h,
    };
}

function draw(context: WidgetOverlayDrawContext): { x: number; y: number; w: number; h: number }[] {
    const { renderer, fontLoader } = context;
    const one = { x: 1, y: 1 };
    last = { input: context.inputScale?.() ?? one, ui: context.overlayTextScale?.() ?? one, width: renderer.width, height: renderer.height };
    const label = currentTapLabel();
    const font = label && fontLoader(FONT_BOLD_12);
    if (!label || !font) return [];
    const { ui } = last;
    const rect = rectOf(label, font.measure(plain(label.text)));
    const border = Math.max(1, Math.round(ui.x));
    renderer.drawRect(rect.x + border, rect.y + border, rect.w - border * 2, rect.h - border * 2, [...FILL, label.alpha]);
    const black: [number, number, number, number] = [0, 0, 0, label.alpha];
    renderer.drawRect(rect.x, rect.y, rect.w, border, black);
    renderer.drawRect(rect.x, rect.y + rect.h - border, rect.w, border, black);
    renderer.drawRect(rect.x, rect.y + border, border, rect.h - border * 2, black);
    renderer.drawRect(rect.x + rect.w - border, rect.y + border, border, rect.h - border * 2, black);
    drawTextGL(
        renderer, fontLoader, label.text,
        rect.x + Math.round(PADDING * ui.x), rect.y + Math.round(TEXT_Y * ui.y),
        rect.w, Math.round(TEXT_HEIGHT * ui.y),
        FONT_BOLD_12, 0xffffff, 0, 0, true, label.alpha, undefined, ui.x, ui.y,
    );
    return [rect];
}

/** Drawn with the click cross: over the interfaces and under the menu. */
export const tapLabelOverlay: WidgetOverlay = {
    drawBeforeMenu: true,
    signature: () => {
        const label = currentTapLabel();
        return label ? `${label.x}:${label.y}:${label.alpha}:${label.text}` : "";
    },
    coverage: () => {
        const label = currentTapLabel();
        return label ? [rectOf(label, plain(label.text).length * MAX_LETTER)] : [];
    },
    draw,
};
